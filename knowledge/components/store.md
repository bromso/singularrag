---
type: Component
title: Store
description: One SQLite connection to .singularrag/index.db that creates the schema and rebuilds it when the version differs.
status: draft
resource: crates/singularrag-core/src/store/mod.rs
tags: [sqlite]
sources:
  - resource: crates/singularrag-core/src/store/schema.rs
    title: Versions, cache tables and DDL
  - resource: crates/singularrag-core/src/store/lock.rs
    title: The advisory indexer lock
  - resource: crates/singularrag-core/src/store/vec.rs
    title: The vector tables
  - resource: crates/singularrag-core/src/knowledge.rs
    title: What is read from the caches
---
The store is the file `.singularrag/index.db` of a workspace: the derived index, three caches of model answers and a small key-value table. There are no migrations. When the schema version in the file differs from the one in the binary, the tables other than the caches are dropped and created again; the caches survive when `cache_version` matches. The next refresh refills the graph, the knowledge layer's ticks refill what it derives, and the retrieval history is lost.

The caches exist so that this rebuild does not ask a model to read every section again.

## Responsibility

Open the database, bring its schema to the version of the binary, hold the connection, and give access to `meta`. It also carries the advisory lock and the `sqlite-vec` tables.

## Interface

- `Store::open(path)`: creates the parent directory and the file, sets mode `0600` on Unix, turns on WAL, foreign keys and a 1000 ms busy timeout, and creates or rebuilds the schema.
- `Store::open_read_only(path)`: a connection for readers. It runs no DDL and fails on a missing file or a version mismatch.
- `Store::open_in_memory()`: the same setup without a file.
- `conn()`, `get_meta(key)`, `set_meta(key, value)`, `schema_version()`, `data_version()`.
- `lock::try_acquire`, `lock::heartbeat`, `lock::release`: the single `indexer_lock` row.
- `vec::ensure_tables`, `insert`, `delete`, `knn`: the tables `section_vec`, `entity_vec` and `relation_vec`.

## Depends on

- `rusqlite` with the bundled SQLite.
- `blake3` hashes, computed by callers, as the keys of the caches.
- `sqlite-vec`, registered as an auto extension once per process before a connection opens. It is the one `unsafe` block allowed in the crate.

## Invariants

- A change to the DDL bumps `SCHEMA_VERSION` (now 8) in the same commit. The DDL uses `CREATE ... IF NOT EXISTS`, so without the bump an existing file keeps its old shape.
- A differing `schema_version`, older or newer, drops every table; those in `CACHE_TABLES` (`extraction_cache`, `embedding_cache`, `steps_cache`) are kept when `cache_version` matches. A new table is dropped by default.
- A change to the shape of a cache table bumps `CACHE_VERSION` (now 1). A differing `cache_version` drops the caches. A file without the key and at schema 5 or later counts as cache version 1.
- A schema rebuild also drops `retrievals` and `retrieval_items`. The retrieval history is not derived from the files and does not come back.
- After a schema rebuild, cached extraction and steps answers are reused without a model call. Embedding is not free: entity and relation descriptions have no cache and are embedded again.
- `meta` goes in a rebuild, `embed_dim` with it, and a cached section vector is used only when its `dim` equals the recorded one. The first embed batch after a rebuild (up to `EMBED_PER_TICK` sections) therefore calls the model although its vectors are cached.
- `extraction_cache` and `steps_cache` are keyed by the hash of the section body alone, so neither the model name nor the prompt invalidates them. `embedding_cache` is keyed by hash and model.
- `vec::ensure_tables` with a different dimension or embedding model clears `embedding_cache` and the entity, relation, step and section-vector rows, and queues each section with a body again.
- Virtual tables are dropped before the others, so their shadow tables go with them.
- The rebuild in `Store::open` takes no indexer lock and is not transactional, and every `Engine::open` goes through it. A new read-only command uses `open_read_only`.
- A reader opens with `open_read_only`. Only a writer rebuilds, so a reader never drops tables under the process that owns them.
- `Store::open` records `schema_version` and `cache_version` in `meta` after the DDL has run, so the recorded versions are those of the last writer.
- `sqlite-vec` is pinned to `=0.1.6` in the workspace `Cargo.toml`.
- `indexer_lock` holds one row with a `pid` and a heartbeat. Another process takes it over when the heartbeat is older than `LOCK_STALE_MS` (10 s), so a holder sends `heartbeat` during long work. The same `pid` may acquire it again: the lock separates processes, not connections.

## Related

- [Index tables](../schemas/index-tables.md): the tables it creates
- [Indexer](indexer.md): the writer that runs under the lock
- [Knowledge layer](knowledge-layer.md): fills the caches
- [Re-extract a corpus](../runbooks/re-extract-a-corpus.md): after a rebuild
