---
type: Decision
title: Per-file vocabulary stamp
description: Each indexed file records the table vocabulary hash it was read with, and a code file is re-indexed when its stamp differs.
status: draft
resource: docs/superpowers/specs/2026-10-15-singularrag-schema-design.md#3-links
sources:
  - resource: crates/singularrag-core/src/index.rs
    title: The stamp and the forced re-index
---
Which words in a code file count as table references depends on the table names in the schema files. When those change, a code file that has not changed holds stale refs. The stamp on its `files` row is how the indexer knows.

## Decision

Store the vocabulary hash on every indexed file, and re-index a code file whose stamp differs from the current hash.

## Context

A refresh can be cut off by its deadline at any point. `docs/superpowers/specs/2026-10-15-singularrag-schema-design.md` records that a single hash for the whole run is either quadratic across deadline-bounded drains or unsafe when a deadline interrupts the forced re-index. A stamp written with each file's rows records exactly which files are done.

## Alternatives set aside

- A run-level hash in `meta`, written early: an interrupted run leaves files on old refs that nothing marks.
- A run-level hash written when a run completes: until one does, every code file looks due again, and repeated cut-off runs redo the same work.
- No forced re-index: unchanged code files keep the refs of the old vocabulary.

## Consequences

- A vocabulary change costs one re-index of each indexed code file, which a deadline can spread over several runs.
- The hash also covers the version of the table-mention rule (`MENTION_RULE`) when the vocabulary is not empty, so a binary with a new rule costs the same one re-index. An index without schema files keeps its stamp.
- Schema files and documents other than JSON are never forced by the stamp, and skipped files have none. A JSON file carries a stamp of its own, the inference rule's version ([Inferred types as symbols](inferred-types-as-symbols.md)).
- `stale_count` does not count files that are only due for their stamp.
- The cost to weigh when revisiting is that one re-read of all code per vocabulary change, spread over deadline-bounded drains.

## Related

- [Indexer](../components/indexer.md): writes and compares the stamp
- [Index tables](../schemas/index-tables.md): `files.vocab` and `table_names`
- [Extraction](../components/extraction.md): the table mentions the vocabulary selects
- [Tables as symbols](tables-as-symbols.md): why tables have code refs
