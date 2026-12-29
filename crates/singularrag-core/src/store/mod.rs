pub mod lock;
pub mod schema;
pub mod vec;

use std::path::Path;

use rusqlite::{Connection, OptionalExtension};

use crate::Result;
use schema::CACHE_TABLES;
pub use schema::{CACHE_VERSION, SCHEMA_VERSION};

/// One SQLite connection to a repo's `.singularrag/index.db`.
#[derive(Debug)]
pub struct Store {
    conn: Connection,
}

impl Store {
    pub fn open(path: &Path) -> Result<Store> {
        register_vec();
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent)?;
        }
        let conn = Connection::open(path)?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o600))?;
        }
        Self::init(conn)
    }

    pub fn open_in_memory() -> Result<Store> {
        register_vec();
        Self::init(Connection::open_in_memory()?)
    }

    /// A second connection for readers (the UI). Read-only at the SQLite level, no DDL,
    /// no meta write; the writer side owns schema rebuilds, so a version mismatch is an
    /// error here rather than a rebuild.
    ///
    /// A WAL database needs the `-shm` file writable by this process even for readers; the
    /// writer creates it with the DB's permissions and both run as the same user, so no extra
    /// handling is needed. Opening from a different user or a read-only or network filesystem
    /// is not supported.
    ///
    /// The `path.exists()` check is a friendlier error, not a guarantee; the open can still
    /// race a rebuild.
    pub fn open_read_only(path: &Path) -> Result<Store> {
        use rusqlite::OpenFlags;
        register_vec();
        if !path.exists() {
            return Err(crate::Error::Config(format!(
                "no index at {}; run `singularrag index`",
                path.display()
            )));
        }
        let conn = Connection::open_with_flags(
            path,
            OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX,
        )?;
        conn.pragma_update(None, "busy_timeout", 1000)?;
        let found = stored_version(&conn)?.unwrap_or(0);
        if found != SCHEMA_VERSION {
            return Err(crate::Error::Config(format!(
                "index schema is v{found}, this build needs v{SCHEMA_VERSION}; run `singularrag index`"
            )));
        }
        Ok(Store { conn })
    }

    fn init(conn: Connection) -> Result<Store> {
        conn.pragma_update(None, "journal_mode", "WAL")?;
        conn.pragma_update(None, "foreign_keys", "ON")?;
        conn.pragma_update(None, "busy_timeout", 1000)?;
        // One transaction for the drop, the DDL and the stamps: a rebuild that stops
        // partway rolls back, so the file never holds old-shape tables without a version.
        let tx =
            rusqlite::Transaction::new_unchecked(&conn, rusqlite::TransactionBehavior::Immediate)?;
        match stored_version(&conn)? {
            Some(found) => {
                let caches_current = stored_cache_version(&conn, found)? == Some(CACHE_VERSION);
                match (found == SCHEMA_VERSION, caches_current) {
                    (true, true) => {}
                    (true, false) => drop_cache_tables(&conn)?,
                    (false, true) => drop_all_but_the_caches(&conn)?,
                    (false, false) => drop_all_tables(&conn)?,
                }
            }
            // No version: a fresh file, where this drops nothing, or tables of an unknown
            // shape (a rebuild from before the transaction above that stopped after
            // `meta` went). Unknown shapes are never kept, the caches included.
            None => drop_all_tables(&conn)?,
        }
        conn.execute_batch(schema::DDL)?;
        for (key, value) in [
            ("schema_version", SCHEMA_VERSION),
            ("cache_version", CACHE_VERSION),
        ] {
            conn.execute(
                "INSERT INTO meta(key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                rusqlite::params![key, value.to_string()],
            )?;
        }
        tx.commit()?;
        Ok(Store { conn })
    }

    pub fn conn(&self) -> &Connection {
        &self.conn
    }

    pub fn schema_version(&self) -> Result<i64> {
        Ok(self
            .get_meta("schema_version")?
            .and_then(|v| v.parse().ok())
            .unwrap_or(0))
    }

    /// SQLite's `PRAGMA data_version`: changes when another connection commits.
    pub fn data_version(&self) -> Result<i64> {
        Ok(self
            .conn
            .query_row("PRAGMA data_version", [], |r| r.get(0))?)
    }

    pub fn get_meta(&self, key: &str) -> Result<Option<String>> {
        Ok(self
            .conn
            .query_row("SELECT value FROM meta WHERE key = ?1", [key], |r| r.get(0))
            .optional()?)
    }

    pub fn set_meta(&self, key: &str, value: &str) -> Result<()> {
        self.conn.execute(
            "INSERT INTO meta(key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            [key, value],
        )?;
        Ok(())
    }
}

/// Registers sqlite-vec as an auto extension, once per process, before any connection opens.
#[allow(unsafe_code)] // the one exception to the crate-wide `deny(unsafe_code)`
fn register_vec() {
    static ONCE: std::sync::Once = std::sync::Once::new();
    // SAFETY: `sqlite3_vec_init` is sqlite-vec's C entry point with the standard extension
    // signature; `sqlite3_auto_extension` expects exactly that function pointer.
    ONCE.call_once(|| unsafe {
        rusqlite::ffi::sqlite3_auto_extension(Some(std::mem::transmute::<
            *const (),
            unsafe extern "C" fn(
                *mut rusqlite::ffi::sqlite3,
                *mut *mut std::ffi::c_char,
                *const rusqlite::ffi::sqlite3_api_routines,
            ) -> std::ffi::c_int,
        >(
            sqlite_vec::sqlite3_vec_init as *const ()
        )));
    });
}

/// The `schema_version` already in the file, or `None` when this is a fresh database.
fn stored_version(conn: &Connection) -> Result<Option<i64>> {
    let has_meta: bool = conn.query_row(
        "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = 'meta'",
        [],
        |r| Ok(r.get::<_, i64>(0)? > 0),
    )?;
    if !has_meta {
        return Ok(None);
    }
    Ok(conn
        .query_row(
            "SELECT value FROM meta WHERE key = 'schema_version'",
            [],
            |r| r.get::<_, String>(0),
        )
        .optional()?
        .and_then(|v| v.parse().ok()))
}

/// The `cache_version` already in the file. A store written before the key existed
/// (schema v5 to v8) already has today's cache shapes — `embedding_cache` gained its
/// `model` column in v5 — so it counts as cache version 1; anything older has none.
fn stored_cache_version(conn: &Connection, schema_version: i64) -> Result<Option<i64>> {
    let found = conn
        .query_row(
            "SELECT value FROM meta WHERE key = 'cache_version'",
            [],
            |r| r.get::<_, String>(0),
        )
        .optional()?;
    Ok(match found {
        Some(v) => v.parse().ok(),
        None => (schema_version >= 5).then_some(1),
    })
}

/// The index is derived from the working tree, so a schema change is resolved by
/// throwing the file's contents away and rebuilding — never by migrating. This drops
/// the content-hash caches too, so it is the path for a `cache_version` change.
fn drop_all_tables(conn: &Connection) -> Result<()> {
    drop_tables_except(conn, &[])
}

/// A `schema_version` change with current caches: everything is rebuilt except the
/// content-hash caches, so a re-index drains without a model call.
fn drop_all_but_the_caches(conn: &Connection) -> Result<()> {
    drop_tables_except(conn, CACHE_TABLES)
}

/// A `cache_version` change on an otherwise current store: only the caches go.
fn drop_cache_tables(conn: &Connection) -> Result<()> {
    for name in CACHE_TABLES {
        conn.execute_batch(&format!("DROP TABLE IF EXISTS \"{name}\""))?;
    }
    Ok(())
}

/// Virtual tables go first so their shadow tables disappear with them.
fn drop_tables_except(conn: &Connection, keep: &[&str]) -> Result<()> {
    for virtual_first in [true, false] {
        let mut stmt = conn.prepare(
            "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'
             AND (sql LIKE 'CREATE VIRTUAL%') = ?1",
        )?;
        let names: Vec<String> = stmt
            .query_map([virtual_first], |r| r.get::<_, String>(0))?
            .collect::<std::result::Result<_, _>>()?;
        for name in names.iter().filter(|n| !keep.contains(&n.as_str())) {
            conn.execute_batch(&format!("DROP TABLE IF EXISTS \"{name}\""))?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn open_creates_db_with_schema_and_wal() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join(".singularrag").join("index.db");
        let store = Store::open(&path).unwrap();
        assert_eq!(store.schema_version().unwrap(), SCHEMA_VERSION);
        let mode: String = store
            .conn()
            .query_row("PRAGMA journal_mode", [], |r| r.get(0))
            .unwrap();
        assert_eq!(mode, "wal");
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let perm = std::fs::metadata(&path).unwrap().permissions().mode() & 0o777;
            assert_eq!(perm, 0o600);
        }
    }

    #[test]
    fn schema_version_is_8() {
        assert_eq!(SCHEMA_VERSION, 8);
    }

    #[test]
    fn a_v7_index_is_rebuilt_as_v8_with_a_vocab_column() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("index.db");
        {
            let store = Store::open(&path).unwrap();
            store.set_meta("schema_version", "7").unwrap();
        }
        let store = Store::open(&path).unwrap();
        assert_eq!(SCHEMA_VERSION, 8);
        assert_eq!(store.schema_version().unwrap(), 8);
        let mut stmt = store.conn().prepare("PRAGMA table_info(files)").unwrap();
        let cols: Vec<String> = stmt
            .query_map([], |r| r.get::<_, String>(1))
            .unwrap()
            .collect::<std::result::Result<_, _>>()
            .unwrap();
        assert!(cols.contains(&"vocab".to_string()), "{cols:?}");
    }

    /// One row in each content-hash cache and one entity, with the real column shapes.
    fn seed_caches(store: &Store) {
        store
            .conn()
            .execute_batch(
                "INSERT INTO extraction_cache(hash, json) VALUES ('h1', '{}');
                 INSERT INTO embedding_cache(hash, model, dim, blob) VALUES ('h2', 'm', 2, x'00000000');
                 INSERT INTO steps_cache(hash, json) VALUES ('h3', '[]');
                 INSERT INTO entities(name, norm_name, type, description) VALUES ('A', 'a', 'concept', 'd');",
            )
            .unwrap();
    }

    fn count(store: &Store, table: &str) -> i64 {
        store
            .conn()
            .query_row(&format!("SELECT COUNT(*) FROM {table}"), [], |r| r.get(0))
            .unwrap()
    }

    /// A rebuild that stopped after `meta` was dropped leaves tables of an unknown
    /// shape and no version. The next open must rebuild them, never stamp them current.
    #[test]
    fn tables_without_a_version_are_rebuilt_not_stamped_current() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("index.db");
        {
            let conn = Connection::open(&path).unwrap();
            conn.execute_batch(
                "CREATE TABLE files (id INTEGER PRIMARY KEY, path TEXT);
                 INSERT INTO files(path) VALUES ('old.rs');",
            )
            .unwrap();
        }
        let store = Store::open(&path).unwrap();
        assert_eq!(store.schema_version().unwrap(), SCHEMA_VERSION);
        let mut stmt = store.conn().prepare("PRAGMA table_info(files)").unwrap();
        let cols: Vec<String> = stmt
            .query_map([], |r| r.get::<_, String>(1))
            .unwrap()
            .collect::<std::result::Result<_, _>>()
            .unwrap();
        assert!(cols.contains(&"vocab".to_string()), "{cols:?}");
        assert_eq!(count(&store, "files"), 0);
    }

    /// The drop, the DDL and the version stamps commit together, so a failure partway
    /// leaves the file exactly as it was.
    #[test]
    fn a_rebuild_that_fails_partway_changes_nothing() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("index.db");
        {
            let store = Store::open(&path).unwrap();
            seed_caches(&store);
            store.set_meta("schema_version", "7").unwrap();
            // A view named like a table the DDL creates makes the DDL fail after the drop.
            store
                .conn()
                .execute_batch("DROP TABLE symbols; CREATE VIEW symbols AS SELECT 1 AS id;")
                .unwrap();
        }
        assert!(Store::open(&path).is_err());
        let conn = Connection::open(&path).unwrap();
        assert_eq!(stored_version(&conn).unwrap(), Some(7));
        let n: i64 = conn
            .query_row("SELECT COUNT(*) FROM entities", [], |r| r.get(0))
            .unwrap();
        assert_eq!(n, 1, "the failed rebuild must not have dropped anything");
    }

    #[test]
    fn a_rebuild_keeps_the_content_hash_caches() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("index.db");
        {
            let store = Store::open(&path).unwrap();
            seed_caches(&store);
            store.set_meta("schema_version", "7").unwrap();
        }
        let store = Store::open(&path).unwrap();
        assert_eq!(store.schema_version().unwrap(), 8);
        for t in ["extraction_cache", "embedding_cache", "steps_cache"] {
            assert_eq!(count(&store, t), 1, "{t} must survive a schema rebuild");
        }
        assert_eq!(count(&store, "entities"), 0, "derived tables are rebuilt");
        for t in ["steps", "step_systems", "steps_cache", "table_names"] {
            let n: i64 = store
                .conn()
                .query_row(
                    "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = ?1",
                    [t],
                    |r| r.get(0),
                )
                .unwrap();
            assert_eq!(n, 1, "missing table {t} after the rebuild");
        }
    }

    #[test]
    fn a_cache_version_change_drops_the_caches() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("index.db");
        {
            let store = Store::open(&path).unwrap();
            seed_caches(&store);
            store.set_meta("cache_version", "0").unwrap();
            store.set_meta("schema_version", "7").unwrap();
        }
        let store = Store::open(&path).unwrap();
        assert_eq!(store.schema_version().unwrap(), 8);
        for t in ["extraction_cache", "embedding_cache", "steps_cache"] {
            assert_eq!(
                count(&store, t),
                0,
                "{t} must be dropped on a cache_version change"
            );
        }
        assert_eq!(count(&store, "entities"), 0);
    }

    /// A store written before `cache_version` existed: from v5 on its caches already
    /// have today's shapes and are kept; before v5 they are dropped.
    #[test]
    fn a_store_without_a_cache_version_keeps_its_caches_from_v5_on() {
        for (from, kept) in [("7", 1), ("5", 1), ("4", 0)] {
            let dir = tempfile::tempdir().unwrap();
            let path = dir.path().join("index.db");
            {
                let store = Store::open(&path).unwrap();
                seed_caches(&store);
                store
                    .conn()
                    .execute("DELETE FROM meta WHERE key = 'cache_version'", [])
                    .unwrap();
                store.set_meta("schema_version", from).unwrap();
            }
            let store = Store::open(&path).unwrap();
            assert_eq!(
                store.get_meta("cache_version").unwrap().as_deref(),
                Some("1")
            );
            for t in ["extraction_cache", "embedding_cache", "steps_cache"] {
                assert_eq!(count(&store, t), kept, "{t} from v{from}");
            }
        }
    }

    #[test]
    fn reopen_is_idempotent() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("index.db");
        Store::open(&path).unwrap();
        let store = Store::open(&path).unwrap();
        assert_eq!(store.schema_version().unwrap(), SCHEMA_VERSION);
    }

    #[test]
    fn version_mismatch_drops_and_recreates_every_table() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("index.db");
        {
            let store = Store::open(&path).unwrap();
            store
                .conn()
                .execute(
                    "INSERT INTO files(path, lang, content_hash, mtime_ms, size, indexed_at_ms, skipped_reason)
                     VALUES ('src/a.ts', 'typescript', 'h', 1, 2, 3, NULL)",
                    [],
                )
                .unwrap();
            store.set_meta("schema_version", "1").unwrap();
        }
        let store = Store::open(&path).unwrap();
        assert_eq!(store.schema_version().unwrap(), SCHEMA_VERSION);
        let files: i64 = store
            .conn()
            .query_row("SELECT COUNT(*) FROM files", [], |r| r.get(0))
            .unwrap();
        assert_eq!(files, 0, "a stale-schema index must be rebuilt, not kept");
        // Same version: nothing is dropped.
        store
            .conn()
            .execute(
                "INSERT INTO files(path, lang, content_hash, mtime_ms, size, indexed_at_ms, skipped_reason)
                 VALUES ('src/b.ts', 'typescript', 'h', 1, 2, 3, NULL)",
                [],
            )
            .unwrap();
        drop(store);
        let store = Store::open(&path).unwrap();
        let files: i64 = store
            .conn()
            .query_row("SELECT COUNT(*) FROM files", [], |r| r.get(0))
            .unwrap();
        assert_eq!(files, 1);
    }

    #[test]
    fn fts_is_stemmed_so_plurals_and_inflections_match() {
        let store = Store::open_in_memory().unwrap();
        store
            .conn()
            .execute(
                "INSERT INTO symbols_fts(rowid, name, name_tokens, signature, path)
                 VALUES (1, 'createSession', 'create session', 'sig', 'src/a.ts')",
                [],
            )
            .unwrap();
        let n: i64 = store
            .conn()
            .query_row(
                "SELECT COUNT(*) FROM symbols_fts WHERE symbols_fts MATCH 'name_tokens:sessions'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(n, 1, "porter stemming should match 'sessions' to 'session'");
    }

    #[test]
    fn meta_roundtrip_and_data_version_changes_on_write() {
        let store = Store::open_in_memory().unwrap();
        assert_eq!(store.get_meta("git_head").unwrap(), None);
        store.set_meta("git_head", "abc").unwrap();
        assert_eq!(store.get_meta("git_head").unwrap(), Some("abc".to_string()));
        // data_version only moves for writes from *other* connections; assert it is readable.
        assert!(store.data_version().unwrap() >= 0);
    }

    #[test]
    fn all_tables_exist() {
        let store = Store::open_in_memory().unwrap();
        for t in [
            "meta",
            "files",
            "symbols",
            "refs",
            "symbols_fts",
            "sections_fts",
            "retrievals",
            "retrieval_items",
            "indexer_lock",
            "entities",
            "entity_mentions",
            "relations",
            "extract_queue",
            "section_embeddings",
            "extraction_cache",
            "embedding_cache",
            "steps",
            "step_systems",
            "steps_cache",
        ] {
            let n: i64 = store
                .conn()
                .query_row(
                    "SELECT COUNT(*) FROM sqlite_master WHERE name = ?1",
                    [t],
                    |r| r.get(0),
                )
                .unwrap();
            assert_eq!(n, 1, "missing table {t}");
        }
    }

    #[test]
    fn read_only_opens_an_existing_index_and_cannot_write() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join(".singularrag/index.db");
        let writer = Store::open(&path).unwrap();
        writer.set_meta("git_head", "abc").unwrap();
        let ro = Store::open_read_only(&path).unwrap();
        assert_eq!(ro.get_meta("git_head").unwrap().as_deref(), Some("abc"));
        assert!(ro.data_version().unwrap() >= 0);
        let err = ro
            .conn()
            .execute("INSERT INTO meta(key, value) VALUES ('x', 'y')", [])
            .unwrap_err();
        assert!(err.to_string().contains("readonly"), "{err}");
    }

    #[test]
    fn read_only_refuses_a_missing_file_and_a_wrong_schema() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("index.db");
        let err = Store::open_read_only(&path).unwrap_err();
        assert!(err.to_string().contains("no index at"), "{err}");
        let writer = Store::open(&path).unwrap();
        writer.set_meta("schema_version", "1").unwrap();
        drop(writer);
        let err = Store::open_read_only(&path).unwrap_err();
        assert!(err.to_string().contains("schema is v1"), "{err}");
    }

    #[test]
    fn read_only_sees_commits_from_the_writer() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("index.db");
        let writer = Store::open(&path).unwrap();
        let ro = Store::open_read_only(&path).unwrap();
        let v1 = ro.data_version().unwrap();
        writer.set_meta("k", "v").unwrap();
        let v2 = ro.data_version().unwrap();
        assert_ne!(
            v1, v2,
            "data_version must change when another connection commits"
        );
        assert_eq!(ro.get_meta("k").unwrap().as_deref(), Some("v"));
    }
}
