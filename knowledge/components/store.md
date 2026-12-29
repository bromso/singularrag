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
  - resource: Cargo.toml
    title: The sqlite-vec pin
---
The store is the file `.singularrag/index.db` of a workspace: the derived index, three caches of model answers, the retrieval history, the indexer lock and a small key-value table. There are no migrations. When the schema version in the file differs from the one in the binary, the tables other than the caches are dropped and those of the DDL are created again; the vector tables come back with the first embedding. The caches survive when `cache_version` matches. The [indexer](indexer.md) and the [knowledge layer](knowledge-layer.md) refill what they derive, and the retrieval history is lost.

The caches exist so that this rebuild does not ask a model to read every section again.

## Responsibility

Open the database, bring its schema to the version of the binary, hold the connection, and give access to `meta`. It also carries the advisory lock and the `sqlite-vec` tables.

## Interface

- `Store::open(path)`: creates the parent directory and the file, sets mode `0600` on Unix, turns on WAL, foreign keys and a 1000 ms busy timeout, and creates or rebuilds the schema.
- `Store::open_read_only(path)`: a connection for readers. It runs no DDL and fails on a missing file or a version mismatch.
- `Store::open_in_memory()`: the same schema setup in memory, without a file, a file mode or WAL.
- `conn()`, `get_meta(key)`, `set_meta(key, value)`, `schema_version()`, `data_version()`.
- `lock::try_acquire`, `lock::heartbeat`, `lock::release`: the single `indexer_lock` row.
- `vec::ensure_tables`, `insert`, `delete`, `knn`: the tables `section_vec`, `entity_vec` and `relation_vec`.

## Depends on

- `rusqlite` with the bundled SQLite.
- Content hashes, computed by callers, as the keys of the caches; the store computes none.
- `sqlite-vec`, registered as an auto extension once per process before a connection opens. The registration is the store's one `unsafe` block.

## Invariants

- A change to the DDL bumps `SCHEMA_VERSION` (now 8) in the same commit. The DDL uses `CREATE ... IF NOT EXISTS`, so without the bump an existing file keeps its old shape.
- A differing `schema_version`, older or newer, drops every table; those in `CACHE_TABLES` (`extraction_cache`, `embedding_cache`, `steps_cache`) are kept when `cache_version` matches. A new table is dropped by default.
- A change to the shape of a cache table bumps `CACHE_VERSION` (now 1). A differing `cache_version` drops the caches. A file without the key and at schema 5 or later counts as cache version 1.
- A schema rebuild also drops `retrievals` and `retrieval_items`. The retrieval history is not derived from the files and does not come back.
- `meta` goes in a rebuild, `embed_dim` and `embed_model` with it, while `embedding_cache` stays. What the [knowledge layer](knowledge-layer.md) reuses from the caches afterwards is its rule, not the store's.
- `extraction_cache` and `steps_cache` have one key column, `hash`, and no model column; the [knowledge layer](knowledge-layer.md) writes the extract model into that key. Nothing in the store invalidates them when a prompt changes. `embedding_cache` is keyed by `hash` and `model`.
- `vec::ensure_tables` with a different dimension or embedding model clears `embedding_cache` and the entity, relation, step and section-vector rows, and queues each section with a body again.
- Virtual tables are dropped before the others, so their shadow tables go with them.
- The rebuild in `Store::open` takes no indexer lock. The drop, the DDL and the two version stamps run in one immediate transaction, so a rebuild that stops partway leaves the file as it was. It rebuilds whoever calls it, so a command that only reads still rebuilds unless it opens with `open_read_only`.
- `open_read_only` never rebuilds, so a reader that uses it cannot drop tables under a writer.
- `Store::open` records `schema_version` and `cache_version` in `meta` after the DDL has run, so the recorded versions are those of the last writer.
- A file that holds tables but no `schema_version` is of unknown shape: every table is dropped, the caches included.
- `sqlite-vec` is pinned to `=0.1.6` in the workspace `Cargo.toml`.
- `indexer_lock` holds one row with a `pid` and a heartbeat. Another process takes it over when the heartbeat is older than `LOCK_STALE_MS` (10 s), so a holder has to call `heartbeat` during long work. The same `pid` may acquire it again: the lock separates processes, not connections.

## Related

- [Index tables](../schemas/index-tables.md): the tables it creates
- [Indexer](indexer.md): the writer that runs under the lock
- [Knowledge layer](knowledge-layer.md): fills the caches
- [Re-extract a corpus](../runbooks/re-extract-a-corpus.md): after a rebuild
