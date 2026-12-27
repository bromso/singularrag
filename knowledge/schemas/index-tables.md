---
type: Schema
title: Index tables
description: The tables of .singularrag/index.db, their keys, who writes them and the rules their rows obey.
status: draft
resource: crates/singularrag-core/src/store/schema.rs
tags: [sqlite]
sources:
  - resource: crates/singularrag-core/src/store/mod.rs
    title: Rebuild on a version mismatch
  - resource: crates/singularrag-core/src/store/vec.rs
    title: The vector tables, outside the DDL
  - resource: crates/singularrag-core/src/index.rs
    title: What the indexer writes
  - resource: crates/singularrag-core/src/knowledge.rs
    title: What the knowledge layer writes
  - resource: crates/singularrag-core/src/journeys.rs
    title: Processes and steps
  - resource: crates/singularrag-core/src/engine.rs
    title: Retrieval recording
---
One SQLite file holds the index of a workspace. Most of it is derived from the files and can be rebuilt; the three cache tables hold model answers that outlive a rebuild, and the two retrieval tables hold history that a rebuild loses.

The DDL string in `schema.rs` creates the tables. The three vector tables are created apart from it, once the embedding dimension is known.

## Shape

Each table is listed with all its columns, key columns in parentheses.

Key value and files:

- `meta` (`key`): `value`. Holds the two versions, `index_version`, `indexed_at_ms`, git heads, embedding model and dimension, and the model outage and rebuild flags.
- `files` (`id`; unique `path`): `lang`, `content_hash`, `mtime_ms`, `size`, `indexed_at_ms`, `skipped_reason` and `vocab`, the vocabulary hash the file was indexed under.

The code and text graph:

- `symbols` (`id`; `file_id`): `name`, `kind`, `line_start`, `line_end`, `signature`.
- `refs` (`id`; `file_id`): a mentioned `name` and its `line`.
- `symbols_fts` (`rowid` = symbol id): full text over `name`, `name_tokens`, `signature` and `path`.
- `sections_fts` (`rowid` = symbol id): full text over `content`; `path` and `name` are stored unindexed.
- `table_names` (`alias`, `file_id`): the `table_name` an alias stands for, per schema file.

Retrieval and locking:

- `retrievals` (`id`): one recorded call with `session_key`, `tool`, `query`, `focus_files`, `budget`, `limit_n`, `index_version`, `git_head`, `stale_count` and `created_at_ms`.
- `retrieval_items` (`retrieval_id`, `rank`): one ranked symbol with `symbol_id`, `path`, `name`, `line_start`, `score`, `served` and `reasons_json`. `symbol_id` is a best-effort pointer only, because ids are reused.
- `indexer_lock` (`id` = 1): `pid` and `heartbeat_at_ms`.

Knowledge:

- `entities` (`id`; unique `norm_name`): `name`, `type`, `description`, `mentions`.
- `entity_mentions` (`entity_id`, `symbol_id`): the sections that state an entity, with `section_hash`.
- `relations` (`id`): `src_entity`, `dst_entity`, `description`, the `symbol_id` that states it and `section_hash`.
- `steps` (`id`; unique `process_id`, `symbol_id`, `ordinal`): `text`, `role_id`, `role_text` and `section_hash`.
- `step_systems` (`step_id`, `entity_id`): the systems a step touches.
- `extract_queue` (`symbol_id`): `hash`, `attempts`, `last_error`, `queued_at_ms`, `claimed_at_ms` and `stage` (0 entities, 1 steps).
- `section_embeddings` (`symbol_id`): the `hash` a section was embedded from.
- `section_vec`, `entity_vec`, `relation_vec`: `vec0` tables with one `embedding` column, `rowid` being the symbol, entity or relation id.

Caches:

- `extraction_cache` (`hash`): `json`, the extraction answer for a section body.
- `embedding_cache` (`hash`, `model`): `dim` and the vector `blob`.
- `steps_cache` (`hash`): `json`, the steps answer for a section body.

## Written by / Read by

- The [indexer](../components/indexer.md) writes `files`, `symbols`, `refs`, both full-text tables, `table_names`, for sections `extract_queue`, and in `meta` the keys `index_version`, `indexed_at_ms`, `git_head` and `git_head:<root>`. It deletes the knowledge rows of a symbol it replaces.
- The knowledge layer (`knowledge.rs`, `journeys.rs`) works the queue and writes entities, mentions, relations, steps, vectors and the caches. A checked-in extraction is loaded through the same tables.
- The engine records `retrievals` and `retrieval_items`.
- Ranking, the map and the other engine calls read the graph. The served UI reads through a read-only connection in `serve/queries.rs`.

## Invariants

- A symbol `id` is not stable: re-indexing a file replaces its symbols and SQLite reuses ids. Anything kept beyond a refresh names `path`, `name` and line, as `retrieval_items` does.
- A ref has no target column. It joins to definitions by `name`.
- A `files` row keeps its `id` when the file is re-indexed, and is deleted when the file is gone.
- Deleting a `files` row cascades to `symbols`, `refs` and `table_names`. The full-text, vector and knowledge tables have no foreign key and are cleared in code.
- `table_names` has `PRIMARY KEY (alias, file_id)`, so two schema files can define the same alias and each row goes with its file. A lookup takes the first `table_name` in order.
- `norm_name` is unique in `entities`: names that normalise alike are one entity.
- `CACHE_TABLES` are keyed by content hash and reference no id of a derived table, which is why they stay valid across a rebuild.
- A queue row with three `attempts` (`MAX_ATTEMPTS`) is not counted as pending and is not claimed for extraction or steps.

## Related

- [Store](../components/store.md): creates and rebuilds these tables
- [Indexer](../components/indexer.md): writes the graph
- [Symbol](../terms/symbol.md): a row of `symbols`
- [Ref](../terms/ref.md): a row of `refs`
- [Retrieval](../terms/retrieval.md): a row of `retrievals`
- [Knowledge layer](../components/knowledge-layer.md): writes the queue, entities and caches
- [Journeys](../components/journeys.md): writes the steps
- [Section](../terms/section.md): a `sections_fts` row
- [Step](../terms/step.md): a row of `steps`
- [Tables as symbols](../decisions/tables-as-symbols.md): the `table` and `column` kinds
- [Per-file vocabulary stamp](../decisions/per-file-vocabulary-stamp.md): `files.vocab`
