use assert_cmd::Command;
use predicates::prelude::*;

fn fixture() -> tempfile::TempDir {
    let dir = tempfile::tempdir().unwrap();
    singularrag_core::fixture::write_ts_mini(dir.path());
    dir
}

#[test]
fn version_prints_name_and_version() {
    Command::cargo_bin("singularrag")
        .unwrap()
        .arg("--version")
        .assert()
        .success()
        .stdout(predicate::str::starts_with("singularrag 0.1.0"));
}

#[test]
fn index_reports_stats() {
    let dir = fixture();
    Command::cargo_bin("singularrag")
        .unwrap()
        .args(["index", "--repo", dir.path().to_str().unwrap()])
        .assert()
        .success()
        .stdout(predicate::str::contains("indexed ").and(predicate::str::contains("skipped ")));
    assert!(dir.path().join(".singularrag/index.db").exists());
}

#[test]
fn query_prints_header_map_and_footer() {
    let dir = fixture();
    Command::cargo_bin("singularrag")
        .unwrap()
        .args([
            "query",
            "session",
            "--budget",
            "512",
            "--repo",
            dir.path().to_str().unwrap(),
        ])
        .assert()
        .success()
        .stdout(
            predicate::str::starts_with("# singularrag · index ")
                .and(predicate::str::contains("\nsrc/auth/session.ts:"))
                .and(predicate::str::contains("symbols shown")),
        );
}

#[test]
fn find_prints_hits() {
    let dir = fixture();
    Command::cargo_bin("singularrag")
        .unwrap()
        .args([
            "find",
            "createSession",
            "--repo",
            dir.path().to_str().unwrap(),
        ])
        .assert()
        .success()
        .stdout(predicate::str::contains(
            "src/auth/session.ts:3  function  export function createSession",
        ));
}

#[test]
fn eval_runs_on_fixture_questions() {
    let dir = fixture();
    let q = dir.path().join("q.toml");
    std::fs::write(&q, "[[question]]\nid = \"L1\"\ncategory = \"locate\"\nquery = \"where are sessions created\"\ngold = [\"src/auth/session.ts::createSession\"]\n").unwrap();
    Command::cargo_bin("singularrag")
        .unwrap()
        .args([
            "eval",
            "--questions",
            q.to_str().unwrap(),
            "--repo",
            dir.path().to_str().unwrap(),
        ])
        .assert()
        .success()
        .stdout(predicate::str::contains(
            "mean recall 1.000 over 1 questions",
        ));
}

#[test]
fn missing_repo_says_which_path_failed() {
    let dir = tempfile::tempdir().unwrap();
    let missing = dir.path().join("no-such-repo");
    Command::cargo_bin("singularrag")
        .unwrap()
        .args(["index", "--repo", missing.to_str().unwrap()])
        .assert()
        .failure()
        .stderr(predicate::str::contains(format!(
            "opening workspace at {}",
            missing.display()
        )));
}

#[test]
fn budget_over_cap_is_clamped_not_rejected() {
    let dir = fixture();
    Command::cargo_bin("singularrag")
        .unwrap()
        .args([
            "query",
            "--budget",
            "999999",
            "--repo",
            dir.path().to_str().unwrap(),
        ])
        .assert()
        .success();
}

#[test]
fn query_takes_repeatable_entities_and_themes() {
    let dir = fixture();
    Command::cargo_bin("singularrag")
        .unwrap()
        .args([
            "query",
            "session",
            "--entity",
            "SessionStore",
            "--entity",
            "createSession",
            "--theme",
            "refresh first",
            "--theme",
            "login flow",
            "--repo",
            dir.path().to_str().unwrap(),
        ])
        .assert()
        .success()
        .stdout(predicate::str::contains("\nsrc/auth/session.ts:"));
}

#[test]
fn help_lists_the_mcp_subcommand() {
    Command::cargo_bin("singularrag")
        .unwrap()
        .arg("--help")
        .assert()
        .success()
        .stdout(predicate::str::contains("mcp").and(predicate::str::contains("stdio")));
}

#[test]
fn mcp_exits_cleanly_when_stdin_closes() {
    let dir = fixture();
    let mut cmd = Command::cargo_bin("singularrag").unwrap();
    cmd.args(["mcp", "--repo", dir.path().to_str().unwrap()]);
    cmd.write_stdin("");
    cmd.timeout(std::time::Duration::from_secs(10))
        .assert()
        .success();
}

#[test]
fn path_prints_the_chain_and_changed_needs_git() {
    let dir = fixture();
    Command::cargo_bin("singularrag")
        .unwrap()
        .args([
            "--repo",
            dir.path().to_str().unwrap(),
            "path",
            "src/cli/login.ts::login",
            "src/auth/session.ts::createSession",
        ])
        .assert()
        .success()
        .stdout(predicate::str::contains("# 1 hop\n"));
    Command::cargo_bin("singularrag")
        .unwrap()
        .args([
            "--repo",
            dir.path().to_str().unwrap(),
            "path",
            "nope.ts::x",
            "src/auth/session.ts::createSession",
        ])
        .assert()
        .failure()
        .stderr(predicate::str::contains(
            "from: nope.ts::x is not in the index",
        ));
    Command::cargo_bin("singularrag")
        .unwrap()
        .args(["--repo", dir.path().to_str().unwrap(), "changed"])
        .assert()
        .failure()
        .stderr(predicate::str::contains("not a git checkout"));
}

#[test]
fn hook_read_reads_stdin_and_prints_a_decision() {
    let dir = fixture();
    Command::cargo_bin("singularrag")
        .unwrap()
        .args(["--repo", dir.path().to_str().unwrap(), "index"])
        .assert()
        .success();
    let session = format!("cli-{}", std::process::id());
    let input = format!(
        r#"{{"session_id":"{session}","cwd":"{}","tool_name":"Read","tool_input":{{"file_path":"{}"}}}}"#,
        dir.path().display(),
        dir.path().join("src/auth/session.ts").display()
    );
    let mut cmd = Command::cargo_bin("singularrag").unwrap();
    cmd.args(["--repo", dir.path().to_str().unwrap(), "hook", "read"])
        .write_stdin(input.clone());
    cmd.assert()
        .success()
        .stdout(predicate::str::contains("\"permissionDecision\":\"deny\""));
    let mut again = Command::cargo_bin("singularrag").unwrap();
    again
        .args(["--repo", dir.path().to_str().unwrap(), "hook", "read"])
        .write_stdin(input);
    again.assert().success().stdout(predicate::str::is_empty());
    let _ = std::fs::remove_dir_all(std::env::temp_dir().join("singularrag-hook").join(&session));
}

#[test]
fn readme_mcp_json_snippet_is_valid_and_points_at_the_mcp_subcommand() {
    let readme =
        std::fs::read_to_string(concat!(env!("CARGO_MANIFEST_DIR"), "/../../README.md")).unwrap();
    // Anchored on the heading, not on the first json fence in the file: this test is
    // about Claude Code's `.mcp.json`, and reordering the README or adding a snippet
    // above it must not silently point the assertions at someone else's config.
    let section = readme
        .find("### Claude Code")
        .expect("a Claude Code section");
    let start =
        readme[section..].find("```json").expect("json snippet") + section + "```json".len();
    let end = readme[start..].find("```").unwrap() + start;
    let v: serde_json::Value = serde_json::from_str(readme[start..end].trim()).unwrap();
    assert_eq!(v["mcpServers"]["singularrag"]["command"], "singularrag");
    assert_eq!(
        v["mcpServers"]["singularrag"]["args"],
        serde_json::json!(["mcp"])
    );
}

#[test]
fn init_writes_the_claude_files() {
    let dir = fixture();
    Command::cargo_bin("singularrag")
        .unwrap()
        .args([
            "--repo",
            dir.path().to_str().unwrap(),
            "init",
            "--host",
            "claude",
        ])
        .assert()
        .success()
        .stdout(
            predicate::str::contains("wrote .claude/settings.local.json")
                .and(predicate::str::contains("wrote .mcp.json")),
        );
    let s = std::fs::read_to_string(dir.path().join(".claude/settings.local.json")).unwrap();
    assert!(
        s.contains("hook read") && s.contains("mcp__singularrag__repo_map"),
        "{s}"
    );
}

#[test]
fn mcp_help_names_all_six_tools() {
    Command::cargo_bin("singularrag")
        .unwrap()
        .arg("--help")
        .assert()
        .success()
        .stdout(predicate::str::contains(
            "repo_map, find_symbol, trace_path, changed, annotate and entities",
        ));
}

#[test]
fn changed_in_a_named_workspace_prefixes_paths() {
    let dir = tempfile::tempdir().unwrap();
    let (app, _) = singularrag_core::fixture::write_workspace(dir.path());
    let git = |args: &[&str]| {
        assert!(std::process::Command::new("git")
            .arg("-C")
            .arg(&app)
            .args(args)
            .status()
            .unwrap()
            .success());
    };
    git(&["init", "-q"]);
    git(&["-c", "user.email=t@t", "-c", "user.name=t", "add", "."]);
    git(&[
        "-c",
        "user.email=t@t",
        "-c",
        "user.name=t",
        "commit",
        "-qm",
        "base",
    ]);
    std::fs::write(
        app.join("src/util/log.ts"),
        "export function log(msg: string): void {\n  // changed\n  console.log(msg);\n}\n",
    )
    .unwrap();
    Command::cargo_bin("singularrag")
        .unwrap()
        .args(["--repo", dir.path().to_str().unwrap(), "changed"])
        .assert()
        .success()
        .stdout(predicate::str::contains("app/src/util/log.ts::log"));
}

#[test]
fn query_and_changed_cover_documents() {
    let dir = tempfile::tempdir().unwrap();
    singularrag_core::fixture::write_docs_mini(dir.path());
    Command::cargo_bin("singularrag")
        .unwrap()
        .args([
            "--repo",
            dir.path().to_str().unwrap(),
            "query",
            "STALE header",
            "--budget",
            "2048",
        ])
        .assert()
        .success()
        .stdout(
            predicate::str::contains("docs/runbook.md:")
                .and(predicate::str::contains("## When the header says STALE")),
        );
    let git = |args: &[&str]| {
        assert!(std::process::Command::new("git")
            .arg("-C")
            .arg(dir.path())
            .args(args)
            .status()
            .unwrap()
            .success());
    };
    git(&["init", "-q"]);
    git(&["-c", "user.email=t@t", "-c", "user.name=t", "add", "."]);
    git(&[
        "-c",
        "user.email=t@t",
        "-c",
        "user.name=t",
        "commit",
        "-qm",
        "base",
    ]);
    std::fs::write(
        dir.path().join("docs/runbook.md"),
        "# Runbook\n\n## When the header says STALE\n\nWait longer.\n",
    )
    .unwrap();
    Command::cargo_bin("singularrag")
        .unwrap()
        .args(["--repo", dir.path().to_str().unwrap(), "changed"])
        .assert()
        .success()
        .stdout(predicate::str::contains(
            "docs/runbook.md::When the header says STALE",
        ));
}

/// A file of this repository, by its path from the workspace root.
fn repo_file(path: &str) -> String {
    let root = std::path::Path::new(concat!(env!("CARGO_MANIFEST_DIR"), "/../.."));
    std::fs::read_to_string(root.join(path)).unwrap()
}

#[test]
fn the_cli_reference_lists_the_subcommands() {
    let reference = repo_file("knowledge/interfaces/cli.md");
    for sub in ["path", "changed", "init", "entities"] {
        let heading = format!("### `singularrag {sub}`");
        assert!(
            reference.lines().any(|l| l == heading),
            "the CLI reference lacks a `{heading}` section"
        );
    }
}

#[test]
fn readme_has_the_models_setup() {
    let readme = repo_file("README.md");
    for needle in ["ollama pull nomic-embed-text", "singularrag doctor"] {
        assert!(readme.contains(needle), "README lacks `{needle}`");
    }
}

#[test]
fn the_mcp_tools_concept_names_all_six_tools() {
    let concept = repo_file("knowledge/interfaces/mcp-tools.md");
    for tool in [
        "repo_map",
        "find_symbol",
        "trace_path",
        "changed",
        "annotate",
        "entities",
    ] {
        assert!(
            concept.contains(&format!("`{tool}`")),
            "mcp-tools.md lacks `{tool}`"
        );
    }
}

#[test]
fn readme_says_who_the_product_is_for_and_points_at_the_bundle() {
    let readme = repo_file("README.md");
    for needle in ["for a person understanding a corpus", "knowledge/index.md"] {
        assert!(readme.contains(needle), "README lacks `{needle}`");
    }
}

#[test]
fn the_walks_runbook_names_the_walk_command() {
    let runbook = repo_file("knowledge/runbooks/run-the-walks.md");
    assert!(
        runbook.contains("`singularrag walk`"),
        "run-the-walks.md lacks `singularrag walk`"
    );
}

/// Golds of the docs question file that exist at its pinned corpus commit only, because the
/// section has since moved into the knowledge bundle. An existing question is never edited,
/// so the exception lives here.
const PINNED_ONLY_GOLDS: [&str; 1] = ["README.md::What the agent sees"];

#[test]
fn the_docs_question_file_loads_and_names_sections_that_exist() {
    let path = concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../e",
        "val/questions-docs.toml"
    );
    let qs = singularrag_core::eval::load_questions(std::path::Path::new(path)).unwrap();
    assert_eq!(qs.len(), 12);
    let cats: std::collections::BTreeSet<&str> = qs.iter().map(|q| q.category.as_str()).collect();
    assert_eq!(
        cats.into_iter().collect::<Vec<_>>(),
        vec!["code-to-doc", "doc-to-code", "locate-doc"]
    );
    // Every gold section must exist in an index of this repository's corpus. The corpus is
    // copied into a tempdir so the test never writes (or waits on the lock of) the
    // checkout's own `.singularrag/index.db`.
    let repo = std::path::Path::new(concat!(env!("CARGO_MANIFEST_DIR"), "/../.."));
    let copy = tempfile::tempdir().unwrap();
    std::fs::copy(repo.join("README.md"), copy.path().join("README.md")).unwrap();
    copy_tree(&repo.join("docs"), &copy.path().join("docs"));
    for krate in ["singularrag", "singularrag-core", "singularrag-bench"] {
        copy_tree(
            &repo.join("crates").join(krate).join("src"),
            &copy.path().join("crates").join(krate).join("src"),
        );
    }
    let mut e = singularrag_core::engine::Engine::open(copy.path(), "docs-gold-check").unwrap();
    e.refresh(std::time::Duration::from_secs(120)).unwrap();
    let indexed = |gold: &str| {
        let (path, name) = gold.split_once("::").unwrap();
        let n: i64 = e
            .store()
            .conn()
            .query_row(
                "SELECT COUNT(*) FROM symbols s JOIN files f ON f.id = s.file_id WHERE f.path = ?1 AND s.name = ?2",
                [path, name],
                |r| r.get(0),
            )
            .unwrap();
        n > 0
    };
    for q in &qs {
        for g in &q.gold {
            assert!(
                PINNED_ONLY_GOLDS.contains(&g.as_str()) || indexed(g),
                "{} gold {g} is not in the index",
                q.id
            );
        }
    }
    for g in PINNED_ONLY_GOLDS {
        assert!(
            !indexed(g),
            "{g} is in the index again: remove it from PINNED_ONLY_GOLDS"
        );
    }
}

fn prose_questions_path() -> &'static str {
    concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../e",
        "val/questions-prose.toml"
    )
}

#[test]
fn the_prose_question_file_has_four_process_questions_whose_gold_exists() {
    let qs = singularrag_core::eval::load_questions(std::path::Path::new(prose_questions_path()))
        .unwrap();
    assert_eq!(qs.len(), 16);
    let mut cats: std::collections::BTreeMap<&str, usize> = Default::default();
    for q in &qs {
        *cats.entry(q.category.as_str()).or_default() += 1;
    }
    assert_eq!(
        cats.into_iter().collect::<Vec<_>>(),
        vec![
            ("entity", 4),
            ("paraphrase", 4),
            ("process", 4),
            ("relation", 4)
        ]
    );
    // Gold is checked against an index of the fixture in a tempdir, the corpus the questions
    // were authored from.
    let dir = tempfile::tempdir().unwrap();
    singularrag_core::fixture::write_prose(dir.path());
    let mut e = singularrag_core::engine::Engine::open(dir.path(), "prose-gold-check").unwrap();
    e.set_models_enabled(false);
    e.refresh(std::time::Duration::from_secs(120)).unwrap();
    for q in &qs {
        assert!(!q.gold.is_empty(), "{} has no gold", q.id);
        for g in &q.gold {
            let (path, name) = g.split_once("::").unwrap();
            let n: i64 = e
                .store()
                .conn()
                .query_row(
                    "SELECT COUNT(*) FROM symbols s JOIN files f ON f.id = s.file_id WHERE f.path = ?1 AND s.name = ?2",
                    [path, name],
                    |r| r.get(0),
                )
                .unwrap();
            assert!(n > 0, "{} gold {g} is not in the index", q.id);
        }
    }
}

#[test]
fn eval_no_models_runs_the_prose_questions() {
    let dir = tempfile::tempdir().unwrap();
    singularrag_core::fixture::write_prose(dir.path());
    Command::cargo_bin("singularrag")
        .unwrap()
        // Nothing listens here: with --no-models the run must never ask.
        .env("SINGULARRAG_OLLAMA_URL", "http://127.0.0.1:9")
        .args([
            "eval",
            "--questions",
            prose_questions_path(),
            "--budget",
            "4096",
            "--no-models",
            "--repo",
            dir.path().to_str().unwrap(),
        ])
        .assert()
        .success()
        .stdout(predicate::str::contains("mean recall"));
}

#[test]
fn eval_with_the_checked_in_extraction_cites_a_process_question_only_through_its_steps() {
    let dir = tempfile::tempdir().unwrap();
    singularrag_core::fixture::write_prose(dir.path());
    let extraction = concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../singularrag-core/fixtures/prose/extraction.json"
    );
    let out = Command::cargo_bin("singularrag")
        .unwrap()
        .env("SINGULARRAG_OLLAMA_URL", "http://127.0.0.1:9")
        .args([
            "eval",
            "--questions",
            prose_questions_path(),
            "--budget",
            "4096",
            "--no-models",
            "--extraction",
            extraction,
            "--repo",
            dir.path().to_str().unwrap(),
        ])
        .assert()
        .success()
        .get_output()
        .stdout
        .clone();
    let stdout = String::from_utf8(out).unwrap();
    assert!(
        stdout.lines().next().unwrap().contains(" cited "),
        "{stdout}"
    );
    // A process question counts only when a rendered step cites its gold section. S3 and
    // S4 name no process, role or step system (a post-mortem document, a concept), so the
    // tool answers them without steps: 2/4 is the measured number (final review, F3).
    assert!(stdout.lines().any(|l| l == "cited 2/4 process"), "{stdout}");
    for (id, cited) in [("S1", "yes"), ("S2", "yes"), ("S3", "no"), ("S4", "no")] {
        assert!(
            stdout
                .lines()
                .any(|l| l.starts_with(&format!("{id:<5} process"))
                    && l.contains(&format!("  {cited:<5}"))),
            "{id}: {stdout}"
        );
    }
}

/// Recursively copy `from` into `to`, skipping build output, dependencies, VCS and index
/// directories.
fn copy_tree(from: &std::path::Path, to: &std::path::Path) {
    std::fs::create_dir_all(to).unwrap();
    for entry in std::fs::read_dir(from).unwrap() {
        let entry = entry.unwrap();
        let name = entry.file_name();
        if [".git", ".singularrag", "target", "node_modules"]
            .iter()
            .any(|skip| name == *skip)
        {
            continue;
        }
        let ty = entry.file_type().unwrap();
        if ty.is_dir() {
            copy_tree(&entry.path(), &to.join(&name));
        } else if ty.is_file() {
            std::fs::copy(entry.path(), to.join(&name)).unwrap();
        }
    }
}

#[test]
fn doctor_reports_ollama_and_the_queue() {
    let dir = tempfile::tempdir().unwrap();
    singularrag_core::fixture::write_docs_mini(dir.path());
    let f = singularrag_core::fake_ollama::FakeOllama::spawn(8);
    Command::cargo_bin("singularrag")
        .unwrap()
        .args(["--repo", dir.path().to_str().unwrap(), "index"])
        .assert()
        .success();
    Command::cargo_bin("singularrag")
        .unwrap()
        .env("SINGULARRAG_OLLAMA_URL", f.url())
        .args(["--repo", dir.path().to_str().unwrap(), "doctor"])
        .assert()
        .success()
        .stdout(
            predicate::str::contains("ollama: ok")
                .and(predicate::str::contains("qwen2.5:7b-instruct: pulled"))
                .and(predicate::str::contains("pending:")),
        );
    Command::cargo_bin("singularrag")
        .unwrap()
        .env("SINGULARRAG_OLLAMA_URL", "http://127.0.0.1:9")
        .args(["--repo", dir.path().to_str().unwrap(), "doctor"])
        .assert()
        .success()
        .stdout(predicate::str::contains("ollama: unreachable"));
}

#[test]
fn entities_answers_from_what_is_extracted_and_never_extracts() {
    let dir = tempfile::tempdir().unwrap();
    singularrag_core::fixture::write_docs_mini(dir.path());
    let f = singularrag_core::fake_ollama::FakeOllama::spawn(32);
    f.set_extraction("Freshness", serde_json::json!({"entities": [{"name": "STALE header", "type": "concept", "description": "the header when files changed"}], "relations": []}));
    Command::cargo_bin("singularrag")
        .unwrap()
        .env("SINGULARRAG_OLLAMA_URL", f.url())
        .args([
            "entities",
            "stale header",
            "--limit",
            "5",
            "--repo",
            dir.path().to_str().unwrap(),
        ])
        .assert()
        .success()
        .stdout(
            predicate::str::starts_with("# singularrag · index ")
                .and(predicate::str::contains("pending"))
                .and(predicate::str::contains("STALE header").not()),
        )
        .stderr(predicate::str::is_match(
            r"entities: [1-9][0-9]* sections not yet extracted; run singularrag serve or mcp to extract them",
        ).unwrap());
    let generate = f
        .calls()
        .iter()
        .filter(|p| p.as_str() == "/api/generate")
        .count();
    assert_eq!(
        generate,
        0,
        "the one-shot CLI never extracts: {:?}",
        f.calls()
    );
}

#[test]
fn walk_runs_a_locate_walk_and_prints_the_footer() {
    let dir = tempfile::tempdir().unwrap();
    singularrag_core::fixture::write_prose(dir.path());
    let walks = tempfile::tempdir().unwrap();
    let file = walks.path().join("walks.toml");
    std::fs::write(
        &file,
        "budget = 2048\n\n[[walk]]\nid = \"W1\"\nkind = \"locate\"\nquery = \"voyage\"\ngold = [\"docs/voyage.md::Voyage\"]\n",
    )
    .unwrap();
    Command::cargo_bin("singularrag")
        .unwrap()
        .args([
            "walk",
            "--questions",
            file.to_str().unwrap(),
            "--no-models",
            "--repo",
            dir.path().to_str().unwrap(),
        ])
        .assert()
        .success()
        .stdout(
            predicate::str::starts_with("id    kind        pass  reached / reason\n")
                .and(predicate::str::is_match(r"\nwalks [01]/1 locate\nwalks [01]/1\n$").unwrap()),
        );
}

fn walks_ci_path() -> &'static str {
    concat!(env!("CARGO_MANIFEST_DIR"), "/../../e", "val/walks-ci.toml")
}
fn prose_extraction_path() -> &'static str {
    concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../singularrag-core/fixtures/prose/extraction.json"
    )
}

#[test]
fn walk_runs_all_four_kinds_on_the_fixtures_without_a_model() {
    let dir = tempfile::tempdir().unwrap();
    singularrag_core::fixture::write_docs_mini(dir.path());
    singularrag_core::fixture::write_prose(dir.path());
    singularrag_core::fixture::write_schema_mini(dir.path());
    singularrag_core::fixture::write_records_mini(dir.path());
    // the change walk needs a git checkout: init and commit the fixture
    for args in [
        vec!["init", "-q"],
        vec!["add", "."],
        vec![
            "-c",
            "user.name=t",
            "-c",
            "user.email=t@t",
            "commit",
            "-q",
            "-m",
            "fixture",
        ],
    ] {
        assert!(std::process::Command::new("git")
            .arg("-C")
            .arg(dir.path())
            .args(&args)
            .status()
            .unwrap()
            .success());
    }
    let out = Command::cargo_bin("singularrag")
        .unwrap()
        .env("SINGULARRAG_OLLAMA_URL", "http://127.0.0.1:9")
        .args([
            "walk",
            "--questions",
            walks_ci_path(),
            "--budget",
            "4096",
            "--no-models",
            "--extraction",
            prose_extraction_path(),
            "--repo",
            dir.path().to_str().unwrap(),
        ])
        .assert()
        .success();
    let stdout = String::from_utf8(out.get_output().stdout.clone()).unwrap();
    assert!(stdout.lines().any(|l| l == "walks 4/4 locate"), "{stdout}");
    assert!(stdout.lines().any(|l| l == "walks 2/2 process"), "{stdout}");
    assert!(
        stdout.lines().any(|l| l == "walks 4/4 connection"),
        "{stdout}"
    );
    assert!(stdout.lines().any(|l| l == "walks 3/3 change"), "{stdout}");
    // the implemented-by link resolved for real, not by accident
    assert!(
        !stdout.contains("not among the steps' implemented-by links"),
        "{stdout}"
    );
    assert!(stdout.ends_with("walks 13/13\n"), "{stdout}");
    // the checkout is clean again after the change walk
    let st = std::process::Command::new("git")
        .arg("-C")
        .arg(dir.path())
        .args(["status", "--porcelain", "--untracked-files=all"])
        .output()
        .unwrap();
    assert!(st.stdout.is_empty());
}

#[test]
fn walk_refuses_a_change_walk_from_a_bare_relative_questions_inside_the_corpus() {
    let dir = tempfile::tempdir().unwrap();
    let src = "export function createSession() {\n  return 1;\n}\n";
    std::fs::create_dir_all(dir.path().join("src")).unwrap();
    std::fs::write(dir.path().join("src/session.ts"), src).unwrap();
    std::fs::write(
        dir.path().join("W.patch"),
        "--- a/src/session.ts\n+++ b/src/session.ts\n@@ -1,3 +1,3 @@\n export function createSession() {\n-  return 1;\n+  return 2;\n }\n",
    )
    .unwrap();
    std::fs::write(
        dir.path().join("walks.toml"),
        "[[walk]]\nid = \"C1\"\nkind = \"change\"\npatch = \"W.patch\"\ngold = [\"src/session.ts::createSession\"]\n",
    )
    .unwrap();
    // commit everything (and ignore the index dir) so the checkout is clean
    std::fs::write(dir.path().join(".gitignore"), ".singularrag/\n").unwrap();
    for args in [
        vec!["init", "-q"],
        vec!["add", "."],
        vec![
            "-c",
            "user.name=t",
            "-c",
            "user.email=t@t",
            "commit",
            "-q",
            "-m",
            "fixture",
        ],
    ] {
        assert!(std::process::Command::new("git")
            .arg("-C")
            .arg(dir.path())
            .args(&args)
            .status()
            .unwrap()
            .success());
    }
    let out = Command::cargo_bin("singularrag")
        .unwrap()
        .env("SINGULARRAG_OLLAMA_URL", "http://127.0.0.1:9")
        .current_dir(dir.path())
        .args(["walk", "--questions", "walks.toml", "--no-models"])
        .assert()
        .success();
    let stdout = String::from_utf8(out.get_output().stdout.clone()).unwrap();
    assert!(
        stdout.contains("walk file lives inside the corpus: refused"),
        "{stdout}"
    );
    assert!(stdout.ends_with("walks 0/1\n"), "{stdout}");
    assert_eq!(
        std::fs::read_to_string(dir.path().join("src/session.ts")).unwrap(),
        src
    );
    let st = std::process::Command::new("git")
        .arg("-C")
        .arg(dir.path())
        .args(["status", "--porcelain", "--untracked-files=all"])
        .output()
        .unwrap();
    assert!(
        st.stdout.is_empty(),
        "{}",
        String::from_utf8_lossy(&st.stdout)
    );
}

#[test]
fn walk_names_the_reason_when_gold_is_wrong() {
    // a scratch walk file in the tempdir's parent with one locate walk whose gold is
    // docs/handbook.md::Nowhere -> "gold not served at 4096" and "walks 0/1"
    let dir = tempfile::tempdir().unwrap();
    singularrag_core::fixture::write_prose(dir.path());
    let walks = tempfile::tempdir().unwrap();
    let file = walks.path().join("walks.toml");
    std::fs::write(
        &file,
        "[[walk]]\nid = \"W1\"\nkind = \"locate\"\nquery = \"voyage\"\ngold = [\"docs/handbook.md::Nowhere\"]\n",
    )
    .unwrap();
    Command::cargo_bin("singularrag")
        .unwrap()
        .env("SINGULARRAG_OLLAMA_URL", "http://127.0.0.1:9")
        .args([
            "walk",
            "--questions",
            file.to_str().unwrap(),
            "--budget",
            "4096",
            "--no-models",
            "--repo",
            dir.path().to_str().unwrap(),
        ])
        .assert()
        .success()
        .stdout(
            predicate::str::contains("gold not served at 4096")
                .and(predicate::str::ends_with("walks 0/1 locate\nwalks 0/1\n")),
        );
}

#[test]
fn the_corpus_walk_files_parse() {
    use singularrag_core::walks::{load_walks, WalkKind};
    let dir = std::path::Path::new(concat!(env!("CARGO_MANIFEST_DIR"), "/../../e", "val"));
    // (file, locate, process, connection, change)
    for (name, kinds) in [
        // the twelve first walks plus R13 to R16 over the record files (inferred types)
        ("walks-repo.toml", [5, 3, 4, 4]),
        ("walks-handbook.toml", [4, 4, 4, 0]),
        ("walks-hono.toml", [4, 0, 4, 4]),
    ] {
        let f = load_walks(&dir.join(name)).unwrap_or_else(|e| panic!("{name}: {e}"));
        assert_eq!(f.walk.len(), kinds.iter().sum::<usize>(), "{name}");
        let count = |k: WalkKind| f.walk.iter().filter(|w| w.kind == k).count();
        let got = [
            count(WalkKind::Locate),
            count(WalkKind::Process),
            count(WalkKind::Connection),
            count(WalkKind::Change),
        ];
        assert_eq!(got, kinds, "{name}: locate, process, connection, change");
        // every change walk's patch is checked in beside the walk file
        for w in f.walk.iter().filter(|w| w.kind == WalkKind::Change) {
            let patch = dir.join(w.patch.as_deref().unwrap());
            assert!(patch.is_file(), "{name} {}: {}", w.id, patch.display());
        }
    }
}
