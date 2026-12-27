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
  - resource: docs/superpowers/specs/2026-10-15-singularrag-schema-design.md#3-links
    title: The table vocabulary and the per-file stamp
---
The indexer turns the files of a workspace into rows of the store. A refresh compares each file's modification time and size with its `files` row, parses what moved, and replaces that file's symbols, refs, full-text rows and queued sections.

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

- The walk (`walk_workspace`): honours `.gitignore` and `.git/info/exclude`, leaves out `.git` and `.singularrag`, and reports files that are `denylisted` or `outside-root`.
- `Language::from_path` and the three extractors described in [extraction](extraction.md).
- The [store](store.md) and its [tables](../schemas/index-tables.md).

## Invariants

- The indexer takes no lock. A caller holds the `indexer_lock` row around a refresh, as `Engine::refresh` does, so two processes do not write the same file rows at once.
- A skipped file has a `files` row with a `skipped_reason` and no symbols. The reasons are `denylisted`, `outside-root`, `too-large` (over `MAX_FILE_BYTES`, 1 MiB, or for a document over `DOC_MAX_BYTES`, 256 KiB), `lockfile`, `unsupported-language`, `binary`, `not-utf8`, `minified`, `secret-like content`, `parse-error` and `unreadable`.
- The secret check runs before any parser and skips the whole file, so no part of a secret-like file reaches a table.
- An `Error::Io` or `Error::Tags` while indexing one file becomes a skip row for that file. Any other error fails the refresh, and so does an error from the walk itself.
- Schema files among the walked entries are processed before all other entries, because the table vocabulary that code is read against comes from them.
- Vanished and newly ignored files are removed after the schema files and before the vocabulary is loaded, so a removed schema file's aliases do not reach the code pass.
- An indexed file is stamped in `files.vocab`: a schema file with the hash of the empty vocabulary, code and documents with the hash of the loaded one. A skipped file has no stamp.
- A code file that was indexed and whose stamp differs from the current hash is re-indexed even when its content is unchanged, and only until the stamp matches. Documents, schema files and skipped files are never forced.
- A file whose content hash is unchanged, and that is not forced, gets only its `mtime_ms` and `size` updated. Its symbols and knowledge rows survive.
- The rows of one file are written in one transaction. The deadline is checked before a file is started, so a changed file is either fully written or counted in `remaining`.
- A cut-off run still writes `index_version` and `indexed_at_ms`.
- `index_version` is the first 12 hex characters of a hash over the path and content hash of the indexed files, in path order.
- Removing or replacing a file's symbols goes through `delete_symbols_for`, which deletes the knowledge rows, aliases and full-text rows before the symbols they are keyed by. The knowledge tables have no foreign key to do it.
- A `symbols_fts` or `sections_fts` row has the `rowid` of its symbol.
- A symbol of kind `section`, `document` or `element` with a non-blank body is written to `sections_fts` and queued for extraction. Tables and columns have no body and are never queued.

## Related

- [Index tables](../schemas/index-tables.md): what a refresh writes
- [Extraction](extraction.md): what turns a file's text into tags
- [Store](store.md): where the rows live
- [Symbol](../terms/symbol.md): a definition row
- [Ref](../terms/ref.md): a mention row
- [Freshness](../terms/freshness.md): how `remaining` is reported
