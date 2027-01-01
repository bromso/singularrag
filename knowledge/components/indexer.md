---
type: Component
title: Indexer
description: Walks the workspace and writes files, symbols, refs, full-text rows and the extraction queue for what changed.
status: draft
resource: crates/singularrag-core/src/index.rs
sources:
  - resource: crates/singularrag-core/src/walk.rs
    title: The walk and its skip reasons
  - resource: crates/singularrag-core/src/doc.rs
    title: Lockfile and document skip reasons
  - resource: crates/singularrag-core/src/engine.rs
    title: The advisory lock around a refresh
  - resource: crates/singularrag-core/src/infer.rs
    title: The inference rule's version and path mentions
---
The indexer turns the files of a workspace into rows of the store. A refresh compares each file's modification time and size with its `files` row. It parses a file whose content changed, or a code file whose vocabulary stamp is old, and replaces that file's symbols, refs, full-text rows and queued sections.

A refresh is incremental and can be cut off by a deadline, so every rule below has to hold across a run that stops half way and a later run that finishes it.

## Responsibility

Decide which files are indexed, skipped, re-indexed or removed, and write the result. Parsing belongs to the [extraction](extraction.md) layer. The indexer calls no model: it only queues document sections for the knowledge layer.

## Interface

- `Indexer::new(store, workspace, config)`: takes a `Store`, a `Workspace` and a `MapConfig`, of which it reads the deny patterns.
- `refresh(deadline)`: one pass, returning `IndexStats`.
- `refresh_with(deadline, on_file)`: the same, calling `on_file` after each entry the walk returned for reading, so a caller can keep a lock alive.
- `stale_count()`: how many walked files are new or differ in modification time or size. It counts no deleted files and no files that only a vocabulary change makes due.
- `IndexStats`: `scanned`, `indexed`, `unchanged`, `skipped`, `removed`, `remaining` and `lock_timeout`, which `Engine::refresh` sets and the indexer itself never does.

## Depends on

- The walk (`walk_workspace`): honours `.gitignore`, `.git/info/exclude`, `.ignore` files and the ignore files of parent directories, leaves out `.git` and `.singularrag`, and reports files that are `denylisted`, and files and links that are `outside-root`.
- `Language::from_path` and the three extractors described in [extraction](extraction.md).
- The [store](store.md) and its [tables](../schemas/index-tables.md).

## Invariants

- A change to what a refresh writes for a file (extraction, content skip rules, secret rules) needs a `SCHEMA_VERSION` bump, or unchanged files keep their old rows. A change to what `table_mentions` emits bumps `MENTION_RULE` instead, which `vocab_hash` mixes in when the vocabulary is not empty, so code files are read once more. A change to what inference emits bumps `INFER_RULE`, which re-reads JSON files once. There is no other extractor version: an unchanged file is otherwise not parsed again.
- A skip decided from the file (too large, secret, parse error and the like) stores its real `mtime_ms` and `size`, so it is not read again until it changes. A skip decided by the walk (`denylisted`, `outside-root`) stores 0 and 0, so the file is read as changed once the walk returns it again: its deny pattern lifted, or its link resolving inside the root.
- A refresh is not one transaction. Each file commits on its own and so does the removal pass. A refresh that fails keeps what it has written and leaves `index_version` and `indexed_at_ms` old, and a file counted in `remaining` keeps its old rows.
- Removal is by absence from the walk: every known path that the walk returns neither to read nor as a skip is deleted, knowledge rows included, whatever the deadline. A walk change that drops entries deletes their knowledge rows; the cached model answers survive.
- The indexer takes no lock. A caller holds the `indexer_lock` row around a refresh, as `Engine::refresh` does, to keep two processes from writing the same file rows at once. The heartbeat is written only between files, and a lock whose heartbeat has gone stale can be taken over; the [store](store.md) has the limit.
- A skipped file has a `files` row with a `skipped_reason` and no symbols. The reasons are `denylisted`, `outside-root`, `too-large` (over `MAX_FILE_BYTES`, 1 MiB, or for a document over `DOC_MAX_BYTES`, 256 KiB), `lockfile`, `unsupported-language`, `binary`, `not-utf8`, `minified` (documents only), `secret-like content`, `parse-error` and `unreadable`.
- The secret check runs before any parser and skips the whole file, so no part of a secret-like file reaches a table.
- An `Error::Io` or `Error::Tags` while indexing one file becomes a skip row for that file. Any other error fails the refresh, and so does an error from the walk itself. Hazard: one directory that cannot be read fails every refresh of the workspace, and with it the calls that refresh first, where one unreadable file is only skipped.
- Schema files and JSON files (`.json`, `.jsonl`, `.ndjson`) among the walked entries are processed before all other entries, because the table vocabulary and the record-file paths that code is read against come from them.
- Vanished and newly ignored files are removed after the schema files and before the vocabulary is loaded, so a removed schema file's aliases do not reach the code pass.
- An indexed file is stamped in `files.vocab`: a schema file with the hash of the empty vocabulary, a JSON file with `infer:` and the inference rule's version, code and other documents with the code stamp. The code stamp is the hash of the loaded vocabulary, extended with the record files' paths, their type names and the inference rule only when the corpus has record files. A skipped file has no stamp.
- A code file or a JSON file that was indexed and whose stamp differs from its current one is re-indexed even when its content is unchanged, and only until the stamp matches. Other documents, schema files and skipped files are never forced.
- A file skipped as `unsupported-language` is read again, unchanged, once the build has a parser for its extension.
- A file whose content hash is unchanged, and that is not forced, gets only its `mtime_ms` and `size` updated. Its symbols and knowledge rows survive.
- The rows of one file are written in one transaction. The deadline is checked before a file is started, so a changed file is either fully written or counted in `remaining`.
- A cut-off run still writes `index_version` and `indexed_at_ms`.
- `index_version` is the first 12 hex characters of a hash over the path, content hash and `vocab` stamp of the indexed files, in path order. The stamp is included because a forced re-read changes a file's refs without changing its content hash.
- Removing or replacing a file's symbols goes through `delete_symbols_for`, which deletes the knowledge rows and full-text rows before the symbols they are keyed by, and the file's `table_names` rows by `file_id`. The knowledge tables have no foreign key to do it.
- A `symbols_fts` or `sections_fts` row has the `rowid` of its symbol.
- A symbol of kind `section`, `document` or `element` with a non-blank body is written to `sections_fts` and queued for extraction. Tables and columns have no body and are never queued.

## Related

- [Index tables](../schemas/index-tables.md): what a refresh writes
- [Extraction](extraction.md): what turns a file's text into tags
- [Store](store.md): where the rows live
- [Symbol](../terms/symbol.md): a definition row
- [Ref](../terms/ref.md): a mention row
- [Freshness](../terms/freshness.md): how `remaining` is reported
- [Knowledge layer](knowledge-layer.md): works the sections it queues
- [map.toml](../schemas/map-toml.md): the deny patterns
- [workspace.toml](../schemas/workspace-toml.md): the roots it walks
- [Section](../terms/section.md): what gets queued
- [Tables as symbols](../decisions/tables-as-symbols.md): why schemas are indexed this way
- [Per-file vocabulary stamp](../decisions/per-file-vocabulary-stamp.md): why unchanged code is read again
- [Inferred types as symbols](../decisions/inferred-types-as-symbols.md): what a JSON file's stamp and the record paths are for
