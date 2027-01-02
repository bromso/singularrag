//! The Engine actor: one OS thread owns the `Engine`; everyone else talks to it over a
//! channel. This is how a `!Sync` Engine serves an async, multi-connection host, and
//! where spec §8's background refresh lives.

use std::path::PathBuf;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::mpsc;
use std::sync::{Arc, Mutex};
use std::thread::JoinHandle;
use std::time::{Duration, Instant};

use singularrag_core::engine::{
    AnnotateRequest, AnnotateResponse, ChangedRequest, ChangedResponse, Engine, EntitiesRequest,
    EntitiesResponse, FindRequest, FindResponse, MapRequest, MapResponse, TraceRequest,
    TraceResponse,
};
use singularrag_core::index::IndexStats;
use singularrag_core::knowledge::KnowledgeTick;
use tokio::sync::oneshot;

/// Errors are stringified at the actor boundary: replies must be `Send + 'static`,
/// and the MCP layer only ever renders them as `is_error` text.
pub type Reply<T> = Result<T, String>;

/// The last background `refresh` the actor saw, plus how many chunks have run. `chunks`
/// exists so callers (and tests) can tell "no drain has happened yet" apart from "the
/// drain finished with nothing remaining" — both look like `remaining == 0` otherwise.
///
/// Not on the serve API (spec §5, Task 4): the watcher is the only freshness writer
/// there. `Job::Stats`/`DrainStats` stay for the MCP drain loop, which is not wired up
/// yet — hence `#[allow(dead_code)]`, matching the note on `Job::Stats` below.
#[allow(dead_code)]
#[derive(Debug, Clone, Default)]
pub struct DrainStats {
    pub last: IndexStats,
    pub chunks: u64,
    /// Knowledge ticks run so far, automatic or asked for.
    pub knowledge_ticks: u64,
}

pub enum Job {
    Map(MapRequest, oneshot::Sender<Reply<MapResponse>>),
    Find(FindRequest, oneshot::Sender<Reply<FindResponse>>),
    Annotate(AnnotateRequest, oneshot::Sender<Reply<AnnotateResponse>>),
    Trace(TraceRequest, oneshot::Sender<Reply<TraceResponse>>),
    Changed(ChangedRequest, oneshot::Sender<Reply<ChangedResponse>>),
    Entities(EntitiesRequest, oneshot::Sender<Reply<EntitiesResponse>>),
    /// One knowledge tick now. The loop ticks on its own; this is for tests.
    #[allow(dead_code)]
    Knowledge(oneshot::Sender<Reply<KnowledgeTick>>),
    /// One budgeted refresh with no retrieval recorded and no drain armed: the file
    /// watcher's job, not a tool response. Constructed by `serve::watcher` through
    /// `EngineHandle::refresh`, and exercised directly by the actor's unit tests.
    Refresh(oneshot::Sender<Reply<IndexStats>>),
    // Constructed only by `EngineHandle::set_refresh_budget`/`stats`, which are currently
    // test-only (see the `#[allow(dead_code)]` note on `DrainStats`).
    #[allow(dead_code)]
    SetRefreshBudget(Duration, oneshot::Sender<Reply<()>>),
    #[allow(dead_code)]
    Stats(oneshot::Sender<Reply<DrainStats>>),
    Shutdown,
}

/// Where the `<client>` part of the session key comes from.
#[derive(Clone)]
pub enum SessionKey {
    /// A process that knows its own name (`serve`, tests): the key is used verbatim.
    /// Built by `serve::run` (`SessionKey::Fixed("serve".into())`); also exercised
    /// directly by the actor's unit tests.
    Fixed(String),
    /// The MCP server: filled from `clientInfo.name` during initialize, read at first job.
    FromHandshake(Arc<Mutex<Option<String>>>),
}

#[derive(Clone)]
pub struct EngineConfig {
    pub root: PathBuf,
    pub session_key: SessionKey,
    pub refresh_budget: Duration,
    /// Overrides the workspace's Ollama URL (tests point it at a fake). `None` lets the
    /// workspace config and `SINGULARRAG_OLLAMA_URL` apply.
    pub models_url: Option<String>,
    /// The knowledge tick's cadence while sections are pending; `None` is `KNOWLEDGE_IDLE`.
    pub knowledge_idle: Option<Duration>,
}

/// How long the loop waits for a job before ticking the knowledge queue again, while
/// sections are pending (or the last tick hit a model outage).
const KNOWLEDGE_IDLE: Duration = Duration::from_secs(30);

#[derive(Clone)]
pub struct EngineHandle {
    tx: mpsc::Sender<Job>,
    /// Jobs sent but not yet received by the actor: a knowledge tick yields while it is
    /// above zero, so a tool call never waits behind a whole tick.
    queued: Arc<AtomicUsize>,
}

const GONE: &str = "engine thread is gone";

impl EngineHandle {
    async fn ask<T>(&self, make: impl FnOnce(oneshot::Sender<Reply<T>>) -> Job) -> Reply<T> {
        let (tx, rx) = oneshot::channel();
        self.queued.fetch_add(1, Ordering::SeqCst);
        self.tx.send(make(tx)).map_err(|_| GONE.to_string())?;
        rx.await.unwrap_or_else(|_| Err(GONE.to_string()))
    }

    pub async fn map(&self, req: MapRequest) -> Reply<MapResponse> {
        self.ask(|tx| Job::Map(req, tx)).await
    }

    pub async fn find(&self, req: FindRequest) -> Reply<FindResponse> {
        self.ask(|tx| Job::Find(req, tx)).await
    }

    pub async fn annotate(&self, req: AnnotateRequest) -> Reply<AnnotateResponse> {
        self.ask(|tx| Job::Annotate(req, tx)).await
    }

    pub async fn trace_path(&self, req: TraceRequest) -> Reply<TraceResponse> {
        self.ask(|tx| Job::Trace(req, tx)).await
    }

    pub async fn changed(&self, req: ChangedRequest) -> Reply<ChangedResponse> {
        self.ask(|tx| Job::Changed(req, tx)).await
    }

    pub async fn entities(&self, req: EntitiesRequest) -> Reply<EntitiesResponse> {
        self.ask(|tx| Job::Entities(req, tx)).await
    }

    // One budgeted refresh with no retrieval recorded. The watcher's job; see the
    // doc comment on `Job::Refresh`.
    pub async fn refresh(&self) -> Reply<IndexStats> {
        self.ask(Job::Refresh).await
    }

    // Test-only for now; see the `#[allow(dead_code)]` note on `DrainStats`.
    #[allow(dead_code)]
    pub async fn set_refresh_budget(&self, budget: Duration) -> Reply<()> {
        self.ask(|tx| Job::SetRefreshBudget(budget, tx)).await
    }

    #[allow(dead_code)]
    pub async fn knowledge_tick(&self) -> Reply<KnowledgeTick> {
        self.ask(Job::Knowledge).await
    }

    #[allow(dead_code)]
    pub async fn stats(&self) -> Reply<DrainStats> {
        self.ask(Job::Stats).await
    }

    pub fn shutdown(&self) {
        self.queued.fetch_add(1, Ordering::SeqCst);
        let _ = self.tx.send(Job::Shutdown);
    }
}

/// Sends the moment the actor thread leaves `run`, by returning *or* by unwinding out
/// of a panic — `Drop` runs either way. That is the point: spec §2's one fatal path is
/// the actor dying, and a panic is how it dies without anyone asking it to.
struct DiedGuard(Option<oneshot::Sender<()>>);

impl Drop for DiedGuard {
    fn drop(&mut self) {
        if let Some(tx) = self.0.take() {
            let _ = tx.send(());
        }
    }
}

/// Returns the handle, the thread's join handle, and a receiver that resolves when the
/// actor thread is gone for any reason. `mcp::run` watches the third.
pub fn spawn(config: EngineConfig) -> (EngineHandle, JoinHandle<()>, oneshot::Receiver<()>) {
    let (tx, rx) = mpsc::channel::<Job>();
    let queued = Arc::new(AtomicUsize::new(0));
    let actor_queued = Arc::clone(&queued);
    let (died_tx, died_rx) = oneshot::channel();
    let join = std::thread::Builder::new()
        .name("singularrag-engine".into())
        .spawn(move || {
            let _died = DiedGuard(Some(died_tx));
            run(config, rx, actor_queued)
        })
        .expect("spawn engine thread");
    (EngineHandle { tx, queued }, join, died_rx)
}

struct Actor {
    config: EngineConfig,
    /// When this actor started, not when its first job arrived: spec §2's session key is
    /// `mcp:<client>:<pid>:<start_ms>`, and `<pid>:<start_ms>` is what makes two runs of
    /// the same host in the same repo tell apart in the retrieval rail.
    start_ms: i64,
    engine: Option<Result<Engine, String>>,
    last_stats: IndexStats,
    /// Number of `drain_chunk` calls that have run a `refresh` (incremented even when
    /// that refresh hit `lock_timeout`), so `Job::Stats` can distinguish "no drain chunk
    /// has run yet" from "a drain chunk ran and found nothing left to do".
    drain_chunks: u64,
    /// True after a response reported stale files and the refresh did not lose the lock.
    drain_pending: bool,
    /// Backlog the current drain is working against: the `stale_count` that armed it,
    /// then each chunk's `remaining`. A chunk that does not shrink it made no progress.
    drain_remaining: usize,
    /// True while sections wait for the knowledge tick: the loop then waits on
    /// `recv_timeout(KNOWLEDGE_IDLE)` instead of blocking forever.
    knowledge_pending: bool,
    /// When the next automatic tick is due while `knowledge_pending`: a deadline rather
    /// than a fresh timeout per job, so steady traffic cannot postpone it forever.
    next_tick_at: Instant,
    knowledge_ticks: u64,
    /// Shared with `EngineHandle`: jobs sent and not yet received.
    queued: Arc<AtomicUsize>,
}

impl Actor {
    fn session_key(&self) -> String {
        match &self.config.session_key {
            SessionKey::Fixed(k) => k.clone(),
            SessionKey::FromHandshake(slot) => {
                let client = slot
                    .lock()
                    .map(|g| g.clone())
                    .unwrap_or(None)
                    .unwrap_or_else(|| "unknown".to_string());
                format!("mcp:{client}:{}:{}", std::process::id(), self.start_ms)
            }
        }
    }

    fn engine(&mut self) -> Result<&mut Engine, String> {
        if self.engine.is_none() {
            let key = self.session_key();
            let opened = Engine::open(&self.config.root, &key)
                .map(|mut e| {
                    e.set_refresh_budget(self.config.refresh_budget);
                    if let Some(url) = &self.config.models_url {
                        e.set_models_url(url);
                    }
                    e
                })
                .map_err(|e| e.to_string());
            self.engine = Some(opened);
        }
        match self.engine.as_mut().expect("set above") {
            Ok(e) => Ok(e),
            Err(msg) => Err(msg.clone()),
        }
    }

    fn note(&mut self, stale_count: usize, lock_timeout: bool) {
        // The plan's Global Constraints: arm the drain only after a response with
        // stale_count > 0 whose refresh did not hit lock_timeout. A response that lost
        // the lock says another process is already indexing this repo, and its backlog
        // is not ours to chase: each doomed chunk would spend LOCK_WAIT_MS discovering
        // the holder again. The next response re-arms us once the lock is free.
        self.drain_pending = stale_count > 0 && !lock_timeout;
        self.drain_remaining = if self.drain_pending { stale_count } else { 0 };
    }

    /// Re-reads the pending count after a job that may have queued sections.
    fn refresh_knowledge_pending(&mut self) {
        if let Some(Ok(e)) = &self.engine {
            if let Ok(x) = e.extras() {
                self.set_knowledge_pending(x.pending > 0);
            }
        }
    }

    fn knowledge_idle(&self) -> Duration {
        self.config.knowledge_idle.unwrap_or(KNOWLEDGE_IDLE)
    }

    /// Arms the cadence deadline when the queue goes from empty to pending.
    fn set_knowledge_pending(&mut self, pending: bool) {
        if pending && !self.knowledge_pending {
            self.next_tick_at = Instant::now() + self.knowledge_idle();
        }
        self.knowledge_pending = pending;
    }

    /// One knowledge tick, yielding as soon as a job is waiting. An outage keeps the
    /// queue armed so the next deadline retries.
    fn knowledge_tick_once(&mut self) -> Reply<KnowledgeTick> {
        let queued = Arc::clone(&self.queued);
        let should_yield = move || queued.load(Ordering::SeqCst) > 0;
        let out = self
            .engine()
            .and_then(|e| e.knowledge_tick(&should_yield).map_err(|e| e.to_string()));
        self.knowledge_ticks += 1;
        // A tick that moved the queue and left more behind, or stopped early because a job
        // was waiting, re-ticks at once (the job goes first: the loop checks for one before
        // every immediate tick); one that found nothing to do, hit an outage, or drained the
        // queue waits out the cadence.
        let mut at_once = false;
        match &out {
            Ok(t) => {
                self.set_knowledge_pending(t.pending > 0 || t.model_error.is_some());
                let progressed = t.embedded + t.extracted + t.stepped > 0;
                let yielded = self.queued.load(Ordering::SeqCst) > 0;
                at_once = t.pending > 0 && t.model_error.is_none() && (progressed || yielded);
            }
            Err(e) => tracing::warn!("knowledge tick failed: {e}"),
        }
        self.next_tick_at = if at_once {
            Instant::now()
        } else {
            Instant::now() + self.knowledge_idle()
        };
        out
    }

    fn handle(&mut self, job: Job) -> bool {
        // Every received job passes through here exactly once.
        // A compare-exchange loop rather than `fetch_update`, which newer stable deprecates.
        let mut cur = self.queued.load(Ordering::SeqCst);
        while cur > 0 {
            match self
                .queued
                .compare_exchange(cur, cur - 1, Ordering::SeqCst, Ordering::SeqCst)
            {
                Ok(_) => break,
                Err(actual) => cur = actual,
            }
        }
        let refreshes = matches!(
            job,
            Job::Map(..)
                | Job::Find(..)
                | Job::Annotate(..)
                | Job::Trace(..)
                | Job::Changed(..)
                | Job::Entities(..)
                | Job::Refresh(..)
        );
        match job {
            Job::Map(req, reply) => {
                let out = self
                    .engine()
                    .and_then(|e| e.repo_map(&req).map_err(|e| e.to_string()));
                if let Ok(r) = &out {
                    self.note(r.stale_count, r.lock_timeout);
                }
                let _ = reply.send(out);
            }
            Job::Find(req, reply) => {
                let out = self
                    .engine()
                    .and_then(|e| e.find_symbol(&req).map_err(|e| e.to_string()));
                if let Ok(r) = &out {
                    self.note(r.stale_count, r.lock_timeout);
                }
                let _ = reply.send(out);
            }
            Job::Annotate(req, reply) => {
                let out = self
                    .engine()
                    .and_then(|e| e.annotate(&req).map_err(|e| e.to_string()));
                if let Ok(r) = &out {
                    self.note(r.stale_count, r.lock_timeout);
                }
                let _ = reply.send(out);
            }
            Job::Trace(req, reply) => {
                let out = self
                    .engine()
                    .and_then(|e| e.trace_path(&req).map_err(|e| e.to_string()));
                if let Ok(r) = &out {
                    self.note(r.stale_count, r.lock_timeout);
                }
                let _ = reply.send(out);
            }
            Job::Changed(req, reply) => {
                let out = self
                    .engine()
                    .and_then(|e| e.changed(&req).map_err(|e| e.to_string()));
                if let Ok(r) = &out {
                    self.note(r.stale_count, r.lock_timeout);
                }
                let _ = reply.send(out);
            }
            Job::Entities(req, reply) => {
                let out = self
                    .engine()
                    .and_then(|e| e.entities(&req).map_err(|e| e.to_string()));
                if let Ok(r) = &out {
                    self.note(r.stale_count, r.lock_timeout);
                }
                let _ = reply.send(out);
            }
            Job::Refresh(reply) => {
                let budget = self.config.refresh_budget;
                let out = self
                    .engine()
                    .and_then(|e| e.refresh(budget).map_err(|e| e.to_string()));
                if let Ok(stats) = &out {
                    self.last_stats = stats.clone();
                    // A refresh from the watcher is not a tool response; it does not arm
                    // the drain (the caller decides whether to refresh again).
                }
                let _ = reply.send(out);
            }
            Job::SetRefreshBudget(budget, reply) => {
                self.config.refresh_budget = budget;
                // A drain that stopped for want of budget deserves another go with the
                // new one; without this, "too small to index a file" would be permanent
                // for the rest of the session.
                if self.drain_remaining > 0 {
                    self.drain_pending = true;
                }
                let out = self.engine().map(|e| e.set_refresh_budget(budget));
                let _ = reply.send(out);
            }
            Job::Stats(reply) => {
                let _ = reply.send(Ok(DrainStats {
                    last: self.last_stats.clone(),
                    chunks: self.drain_chunks,
                    knowledge_ticks: self.knowledge_ticks,
                }));
            }
            Job::Knowledge(reply) => {
                let out = self.knowledge_tick_once();
                let _ = reply.send(out);
            }
            Job::Shutdown => return false,
        }
        if refreshes {
            self.refresh_knowledge_pending();
        }
        true
    }

    /// One drain chunk. Returns true when more work remains, the lock was ours, and
    /// this chunk actually shrank the backlog.
    ///
    /// The progress term is what keeps a budget smaller than one file's parse from
    /// spinning: `Indexer::refresh_with` walks the tree before it looks at the deadline,
    /// so such a chunk indexes nothing, reports the same `remaining` as the last one, and
    /// would re-arm the drain forever — re-walking, rewriting meta and taking the
    /// advisory lock tens of times a second. Progress is measured as the backlog
    /// shrinking rather than as `indexed + skipped + removed > 0`, because the walk
    /// re-reports denylisted files (`.env` and friends) in `skipped` on *every* chunk,
    /// so that sum is never zero on a real repo. `indexed`/`removed` are still accepted
    /// as progress on their own, so a chunk that keeps up with a repo being edited
    /// underneath it is not mistaken for a stalled one.
    fn drain_chunk(&mut self) -> bool {
        let budget = self.config.refresh_budget;
        let Ok(engine) = self.engine() else {
            return false;
        };
        let refreshed = engine.refresh(budget);
        self.drain_chunks += 1;
        match refreshed {
            Ok(stats) => {
                let progressed = stats.indexed > 0
                    || stats.removed > 0
                    || stats.remaining < self.drain_remaining;
                let more = stats.remaining > 0 && !stats.lock_timeout && progressed;
                if stats.remaining > 0 && !stats.lock_timeout && !progressed {
                    tracing::warn!(
                        "refresh budget too small to index a file; background drain stopped"
                    );
                }
                self.drain_remaining = stats.remaining;
                self.last_stats = stats;
                more
            }
            Err(e) => {
                tracing::warn!("background refresh failed: {e}");
                false
            }
        }
    }
}

fn run(config: EngineConfig, rx: mpsc::Receiver<Job>, queued: Arc<AtomicUsize>) {
    let mut actor = Actor {
        config,
        start_ms: singularrag_core::time::now_ms(),
        engine: None,
        last_stats: IndexStats::default(),
        drain_chunks: 0,
        drain_pending: false,
        drain_remaining: 0,
        knowledge_pending: false,
        next_tick_at: Instant::now(),
        knowledge_ticks: 0,
        queued,
    };
    loop {
        if actor.drain_pending {
            // Prefer jobs; drain only when the queue is empty.
            match rx.try_recv() {
                Ok(job) => {
                    if !actor.handle(job) {
                        return;
                    }
                    continue;
                }
                Err(mpsc::TryRecvError::Disconnected) => return,
                Err(mpsc::TryRecvError::Empty) => {
                    actor.drain_pending = actor.drain_chunk();
                    if !actor.drain_pending {
                        let _ = actor.knowledge_tick_once();
                    }
                    continue;
                }
            }
        }
        if actor.knowledge_pending {
            let wait = actor.next_tick_at.saturating_duration_since(Instant::now());
            if wait.is_zero() {
                // A job that arrived during the last tick goes before the next one.
                match rx.try_recv() {
                    Ok(job) => {
                        if !actor.handle(job) {
                            return;
                        }
                    }
                    Err(mpsc::TryRecvError::Disconnected) => return,
                    Err(mpsc::TryRecvError::Empty) => {
                        let _ = actor.knowledge_tick_once();
                    }
                }
                continue;
            }
            match rx.recv_timeout(wait) {
                Ok(job) => {
                    if !actor.handle(job) {
                        return;
                    }
                }
                Err(mpsc::RecvTimeoutError::Timeout) => {
                    let _ = actor.knowledge_tick_once();
                }
                Err(mpsc::RecvTimeoutError::Disconnected) => return,
            }
            continue;
        }
        // Nothing to drain and nothing queued for the knowledge tick: block.
        // `drain_pending` and `knowledge_pending` only change inside this loop, so there
        // is nothing a timeout could wake up to notice.
        match rx.recv() {
            Ok(job) => {
                if !actor.handle(job) {
                    return;
                }
            }
            Err(mpsc::RecvError) => return,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use singularrag_core::engine::{Engine, REFRESH_BUDGET};
    use singularrag_core::fixture::write_ts_mini;
    use singularrag_core::store::{lock, Store};
    use std::time::Duration;

    fn fixture() -> tempfile::TempDir {
        let dir = tempfile::tempdir().unwrap();
        write_ts_mini(dir.path());
        dir
    }

    fn config(root: &std::path::Path, budget: Duration) -> EngineConfig {
        EngineConfig {
            root: root.to_path_buf(),
            session_key: SessionKey::FromHandshake(Arc::new(Mutex::new(Some(
                "test-client".into(),
            )))),
            refresh_budget: budget,
            models_url: None,
            knowledge_idle: None,
        }
    }

    #[tokio::test]
    async fn map_and_find_match_a_direct_engine_call() {
        let dir = fixture();
        let (handle, _join, _died) = spawn(config(dir.path(), REFRESH_BUDGET));
        let map = handle
            .map(MapRequest {
                query: Some("session".into()),
                ..Default::default()
            })
            .await
            .unwrap();
        assert!(map.text.starts_with("# singularrag · index "));
        assert!(map
            .text
            .lines()
            .any(|l| l.starts_with("src/auth/session.ts:")));
        let find = handle
            .find(FindRequest {
                name: "createSession".into(),
                kind: None,
                limit: 10,
            })
            .await
            .unwrap();
        assert!(find
            .text
            .contains("src/auth/session.ts:3  function  export function createSession"));

        // Same text the engine produces directly for the same inputs (modulo retrieval id).
        let mut e = Engine::open(dir.path(), "direct").unwrap();
        let direct = e
            .repo_map(&MapRequest {
                query: Some("session".into()),
                ..Default::default()
            })
            .unwrap();
        let strip = |s: &str| s.lines().skip(1).collect::<Vec<_>>().join("\n");
        assert_eq!(strip(&map.text), strip(&direct.text));
    }

    #[tokio::test]
    async fn session_key_carries_client_name_pid_and_start() {
        let dir = fixture();
        let (handle, _join, _died) = spawn(config(dir.path(), REFRESH_BUDGET));
        handle.map(MapRequest::default()).await.unwrap();
        let store = Store::open(&dir.path().join(".singularrag/index.db")).unwrap();
        let key: String = store
            .conn()
            .query_row(
                "SELECT session_key FROM retrievals ORDER BY id DESC LIMIT 1",
                [],
                |r| r.get(0),
            )
            .unwrap();
        let parts: Vec<&str> = key.split(':').collect();
        assert_eq!(parts.len(), 4, "{key}");
        assert_eq!(parts[0], "mcp");
        assert_eq!(parts[1], "test-client");
        assert_eq!(parts[2], std::process::id().to_string());
        assert!(parts[3].parse::<i64>().unwrap() > 0);
    }

    #[tokio::test]
    async fn unknown_client_when_initialize_never_ran() {
        let dir = fixture();
        let mut cfg = config(dir.path(), REFRESH_BUDGET);
        cfg.session_key = SessionKey::FromHandshake(Arc::new(Mutex::new(None)));
        let (handle, _join, _died) = spawn(cfg);
        handle.map(MapRequest::default()).await.unwrap();
        let store = Store::open(&dir.path().join(".singularrag/index.db")).unwrap();
        let key: String = store
            .conn()
            .query_row(
                "SELECT session_key FROM retrievals ORDER BY id DESC LIMIT 1",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert!(key.starts_with("mcp:unknown:"), "{key}");
    }

    #[tokio::test]
    async fn stale_first_response_is_drained_in_the_background() {
        let dir = fixture();
        // Zero budget: the first call indexes nothing and reports STALE.
        let (handle, _join, _died) = spawn(config(dir.path(), Duration::ZERO));
        let first = handle.map(MapRequest::default()).await.unwrap();
        assert!(first.stale_count > 0, "{first:?}");
        // The drain uses the same (zero) budget, so it cannot make progress by itself;
        // raise the budget through the handle and wait for the drain to finish.
        handle.set_refresh_budget(REFRESH_BUDGET).await.unwrap();
        let deadline = std::time::Instant::now() + Duration::from_secs(10);
        let final_stats = loop {
            let stats = handle.stats().await.unwrap();
            if stats.chunks >= 1 && stats.last.remaining == 0 {
                break stats;
            }
            assert!(
                std::time::Instant::now() < deadline,
                "drain never finished: {stats:?}"
            );
            tokio::time::sleep(Duration::from_millis(50)).await;
        };
        assert!(final_stats.chunks >= 1);
        let second = handle.map(MapRequest::default()).await.unwrap();
        assert_eq!(second.stale_count, 0);
        assert!(second.text.contains("· fresh ·"));
    }

    /// A budget too small to index even one file makes every chunk identical: the walk
    /// runs, nothing is indexed, `remaining` does not move. Without a progress term the
    /// actor re-arms forever and burns a core (measured at ~85% on a real repo with
    /// `--refresh-budget-ms 1`). One chunk, then silence.
    #[tokio::test]
    async fn a_chunk_that_makes_no_progress_stops_the_drain() {
        let dir = fixture();
        let (handle, _join, _died) = spawn(config(dir.path(), Duration::ZERO));
        let first = handle.map(MapRequest::default()).await.unwrap();
        assert!(first.stale_count > 0, "{first:?}");
        tokio::time::sleep(Duration::from_millis(300)).await;
        let a = handle.stats().await.unwrap();
        tokio::time::sleep(Duration::from_millis(300)).await;
        let b = handle.stats().await.unwrap();
        assert_eq!(
            a.chunks, b.chunks,
            "the drain kept re-arming with no progress: {a:?} then {b:?}"
        );
        assert!(
            a.chunks <= 1,
            "one no-progress chunk is enough to stop: {a:?}"
        );
    }

    #[tokio::test]
    async fn drain_does_not_run_while_another_process_holds_the_lock() {
        let dir = fixture();
        let store = Store::open(&dir.path().join(".singularrag/index.db")).unwrap();
        let foreign_pid = std::process::id() + 1;
        assert!(lock::try_acquire(&store, foreign_pid, singularrag_core::time::now_ms()).unwrap());
        let (handle, _join, _died) = spawn(config(dir.path(), REFRESH_BUDGET));
        let first = handle.map(MapRequest::default()).await.unwrap();
        assert!(first.stale_count > 0);
        tokio::time::sleep(Duration::from_millis(300)).await;
        let n: i64 = store
            .conn()
            .query_row("SELECT COUNT(*) FROM symbols", [], |r| r.get(0))
            .unwrap();
        assert_eq!(
            n, 0,
            "drain indexed while the lock was held by another process"
        );
        let stats = handle.stats().await.unwrap();
        assert_eq!(
            stats.chunks, 0,
            "a response whose refresh lost the lock must not arm the drain at all: {stats:?}"
        );
        lock::release(&store, foreign_pid).unwrap();
    }

    #[tokio::test]
    async fn bad_root_yields_errors_and_the_actor_stays_alive() {
        let cfg = EngineConfig {
            root: std::path::PathBuf::from("/nonexistent/singularrag-test-root"),
            session_key: SessionKey::FromHandshake(Arc::new(Mutex::new(None))),
            refresh_budget: REFRESH_BUDGET,
            models_url: None,
            knowledge_idle: None,
        };
        let (handle, _join, _died) = spawn(cfg);
        let err = handle.map(MapRequest::default()).await.unwrap_err();
        assert!(err.contains("/nonexistent/singularrag-test-root"), "{err}");
        let err2 = handle
            .find(FindRequest {
                name: "x".into(),
                kind: None,
                limit: 5,
            })
            .await
            .unwrap_err();
        assert!(err2.contains("/nonexistent/singularrag-test-root"));
    }

    /// Spec §2's only fatal path: the actor thread dying. `mcp::run` selects on this
    /// receiver and exits non-zero so the host restarts the server instead of every
    /// later tool call answering "engine thread is gone" forever. The signal is a guard
    /// whose `Drop` sends, so it fires on a panic (which unwinds through it) exactly as
    /// it does on a clean return; a clean return is what this test can observe in-process.
    #[tokio::test]
    async fn the_died_signal_fires_when_the_actor_thread_leaves() {
        let dir = fixture();
        let (handle, join, died) = spawn(config(dir.path(), REFRESH_BUDGET));
        handle.map(MapRequest::default()).await.unwrap();
        handle.shutdown();
        join.join().unwrap();
        tokio::time::timeout(Duration::from_secs(5), died)
            .await
            .expect("died signal never fired")
            .expect("died sender was dropped without sending");
    }

    #[tokio::test]
    async fn dropped_engine_thread_reports_gone() {
        let dir = fixture();
        let (handle, join, _died) = spawn(config(dir.path(), REFRESH_BUDGET));
        handle.shutdown();
        join.join().unwrap();
        let err = handle.map(MapRequest::default()).await.unwrap_err();
        assert!(err.contains("engine thread is gone"), "{err}");
    }

    #[tokio::test]
    async fn fixed_session_key_is_used_verbatim() {
        let dir = fixture();
        let (handle, _join, _died) = spawn(EngineConfig {
            root: dir.path().to_path_buf(),
            session_key: SessionKey::Fixed("serve".into()),
            refresh_budget: REFRESH_BUDGET,
            models_url: None,
            knowledge_idle: None,
        });
        handle.map(MapRequest::default()).await.unwrap();
        let store = Store::open(&dir.path().join(".singularrag/index.db")).unwrap();
        let key: String = store
            .conn()
            .query_row(
                "SELECT session_key FROM retrievals ORDER BY id DESC LIMIT 1",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(key, "serve");
    }

    #[tokio::test]
    async fn refresh_job_indexes_and_returns_stats() {
        let dir = fixture();
        let (handle, _join, _died) = spawn(config(dir.path(), REFRESH_BUDGET));
        let stats = handle.refresh().await.unwrap();
        assert!(stats.indexed >= 4, "{stats:?}");
        assert_eq!(stats.remaining, 0);
        assert!(!stats.lock_timeout);
        let again = handle.refresh().await.unwrap();
        assert_eq!(again.indexed, 0);
        assert!(again.unchanged >= 4);
        // A refresh is not a retrieval: nothing recorded.
        let store = Store::open(&dir.path().join(".singularrag/index.db")).unwrap();
        let n: i64 = store
            .conn()
            .query_row("SELECT COUNT(*) FROM retrievals", [], |r| r.get(0))
            .unwrap();
        assert_eq!(n, 0);
    }

    #[tokio::test]
    async fn refresh_job_reports_lock_timeout_under_a_foreign_lock() {
        let dir = fixture();
        let store = Store::open(&dir.path().join(".singularrag/index.db")).unwrap();
        let foreign = std::process::id() + 1;
        assert!(lock::try_acquire(&store, foreign, singularrag_core::time::now_ms()).unwrap());
        let (handle, _join, _died) = spawn(config(dir.path(), REFRESH_BUDGET));
        let stats = handle.refresh().await.unwrap();
        assert!(stats.lock_timeout);
        assert_eq!(stats.indexed, 0);
        lock::release(&store, foreign).unwrap();
    }

    fn models_config(root: &std::path::Path, url: String) -> EngineConfig {
        EngineConfig {
            models_url: Some(url),
            ..config(root, REFRESH_BUDGET)
        }
    }

    #[tokio::test]
    async fn the_actor_ticks_the_queue_between_jobs_and_the_header_counts_down() {
        let dir = tempfile::tempdir().unwrap();
        singularrag_core::fixture::write_docs_mini(dir.path());
        let f = singularrag_core::fake_ollama::FakeOllama::spawn(8);
        let (handle, join, _died) = spawn(models_config(dir.path(), f.url()));
        let first = handle
            .map(MapRequest {
                query: Some("stale".into()),
                ..Default::default()
            })
            .await
            .unwrap();
        assert!(
            first.text.contains("entities: ") && first.text.contains(" pending"),
            "{}",
            first.text.lines().next().unwrap()
        );
        for _ in 0..10 {
            handle.knowledge_tick().await.unwrap();
        }
        let later = handle
            .map(MapRequest {
                query: Some("stale".into()),
                ..Default::default()
            })
            .await
            .unwrap();
        assert!(
            !later.text.contains("pending"),
            "{}",
            later.text.lines().next().unwrap()
        );
        handle.shutdown();
        join.join().unwrap();
    }

    #[tokio::test]
    async fn a_model_outage_mid_tick_leaves_the_queue_intact() {
        let dir = tempfile::tempdir().unwrap();
        singularrag_core::fixture::write_docs_mini(dir.path());
        let f = singularrag_core::fake_ollama::FakeOllama::spawn(8);
        let (handle, join, _died) = spawn(models_config(dir.path(), f.url()));
        let stale = || MapRequest {
            query: Some("stale".into()),
            ..Default::default()
        };
        handle.map(stale()).await.unwrap();
        let t = handle.knowledge_tick().await.unwrap();
        assert!(t.embedded > 0);
        f.set_down(true);
        let t = handle.knowledge_tick().await.unwrap();
        assert!(t.model_error.is_some() && t.extracted == 0, "{t:?}");
        let m = handle.map(stale()).await.unwrap();
        assert!(
            m.text.contains("models: unavailable") && m.text.contains("pending"),
            "{}",
            m.text.lines().next().unwrap()
        );
        f.set_down(false);
        for _ in 0..10 {
            handle.knowledge_tick().await.unwrap();
        }
        let m = handle.map(stale()).await.unwrap();
        assert!(
            !m.text.contains("models: unavailable") && !m.text.contains("pending"),
            "{}",
            m.text.lines().next().unwrap()
        );
        handle.shutdown();
        join.join().unwrap();
    }

    #[tokio::test]
    async fn a_waiting_job_stops_the_tick_between_sections() {
        let dir = tempfile::tempdir().unwrap();
        singularrag_core::fixture::write_docs_mini(dir.path());
        let f = singularrag_core::fake_ollama::FakeOllama::spawn(8);
        let (handle, join, _died) = spawn(models_config(dir.path(), f.url()));
        handle.map(MapRequest::default()).await.unwrap();
        f.set_generate_delay(Duration::from_millis(300));
        let h = handle.clone();
        let tick = tokio::spawn(async move { h.knowledge_tick().await });
        tokio::time::sleep(Duration::from_millis(100)).await;
        let started = std::time::Instant::now();
        handle.map(MapRequest::default()).await.unwrap();
        assert!(
            started.elapsed() < Duration::from_secs(2),
            "{:?}",
            started.elapsed()
        );
        let t = tick.await.unwrap().unwrap();
        assert!(t.extracted <= 1 && t.pending > 0, "{t:?}");
        handle.shutdown();
        join.join().unwrap();
    }

    #[tokio::test]
    async fn a_tick_that_made_progress_reticks_at_once_and_jobs_still_go_first() {
        let dir = tempfile::tempdir().unwrap();
        singularrag_core::fixture::write_docs_mini(dir.path());
        let mut many = String::from("# Many\n\n");
        for i in 0..12 {
            many.push_str(&format!(
                "## Section {i}\n\nThe {i}th section has a sentence.\n\n"
            ));
        }
        std::fs::write(dir.path().join("docs/many.md"), many).unwrap();
        let f = singularrag_core::fake_ollama::FakeOllama::spawn(8);
        // A four-second cadence and 15+ sections (5 per tick). The first tick waits one
        // cadence; after it, a tick that made progress must re-tick at once. Waiting the
        // cadence before every tick would take at least `ticks * cadence`, so that is the
        // bound: it scales with the work, where a fixed deadline failed on a slow runner.
        let cadence = Duration::from_secs(4);
        let (handle, join, _died) = spawn(EngineConfig {
            knowledge_idle: Some(cadence),
            ..models_config(dir.path(), f.url())
        });
        let started = std::time::Instant::now();
        // A ceiling only: the loop returns as soon as the queue is empty.
        let until = started + Duration::from_secs(120);
        let mut drained = false;
        while std::time::Instant::now() < until {
            let r = handle.map(MapRequest::default()).await.unwrap();
            if !r.text.lines().next().unwrap_or("").contains("entities:") {
                drained = true;
                break;
            }
            tokio::time::sleep(Duration::from_millis(100)).await;
        }
        let elapsed = started.elapsed();
        let stats = handle.stats().await.unwrap();
        assert!(drained, "the queue did not drain within 120 s: {stats:?}");
        assert!(stats.knowledge_ticks >= 3, "{stats:?}");
        let ticks = u32::try_from(stats.knowledge_ticks).unwrap();
        assert!(
            elapsed < cadence * ticks,
            "{ticks} ticks took {elapsed:?}: they waited the cadence between them"
        );
        handle.shutdown();
        join.join().unwrap();
    }

    #[tokio::test]
    async fn the_tick_keeps_its_cadence_under_steady_traffic() {
        let dir = tempfile::tempdir().unwrap();
        singularrag_core::fixture::write_docs_mini(dir.path());
        let f = singularrag_core::fake_ollama::FakeOllama::spawn(8);
        let (handle, join, _died) = spawn(EngineConfig {
            knowledge_idle: Some(Duration::from_millis(200)),
            ..models_config(dir.path(), f.url())
        });
        // Traffic never stops, so only a tick that keeps its cadence can run. The window
        // is a ceiling: the loop ends at the first tick.
        let until = std::time::Instant::now() + Duration::from_secs(30);
        let mut stats = handle.stats().await.unwrap();
        while stats.knowledge_ticks == 0 && std::time::Instant::now() < until {
            handle.map(MapRequest::default()).await.unwrap();
            tokio::time::sleep(Duration::from_millis(50)).await;
            stats = handle.stats().await.unwrap();
        }
        assert!(stats.knowledge_ticks >= 1, "{stats:?}");
        handle.shutdown();
        join.join().unwrap();
    }
}
