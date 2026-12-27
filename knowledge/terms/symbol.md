---
type: Term
title: Symbol
description: A named, line-ranged definition in an indexed file, and the unit the repo map ranks and serves
status: draft
sources:
  - resource: crates/singularrag-core/src/store/schema.rs
    title: The symbols table
  - resource: crates/singularrag-core/src/index.rs
    title: Writes and deletes symbol rows
  - resource: crates/singularrag-core/src/lang.rs
    title: Code tags
  - resource: crates/singularrag-core/src/doc.rs
    title: Document symbols
  - resource: crates/singularrag-core/src/schema.rs
    title: Table and column symbols
  - resource: ui/src/lib/join.ts
    title: Joins recorded items to current symbols
---
A symbol is one row in `symbols`: a file, a `name`, a `kind`, `line_start`, `line_end` and a `signature`. Tree-sitter tags produce code symbols, the document extractor produces `section`, `element`, `rule`, `key` and `document` symbols, and the schema parsers produce `table` and `column` symbols. The repo map ranks and serves symbols, and walk files name them as `path::name`. Re-indexing a file deletes its rows and inserts new ones, and SQLite reuses ids, so an id does not identify a symbol over time. An id therefore cannot be trusted alone across a re-index; a join checks path and name, and uses the line to choose between duplicates.

## Related

- [Section](section.md): a symbol whose body text is searchable
- [Ref](ref.md): a mention of a symbol name
- [Retrieval](retrieval.md): a record of which symbols a call served
- [Extraction](../components/extraction.md): produces symbols
- [Indexer](../components/indexer.md): writes them
