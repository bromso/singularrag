---
type: Term
title: Ref
description: A mention of a name by a file, which links the file to every symbol of that name
status: draft
sources:
  - resource: crates/singularrag-core/src/store/schema.rs
    title: The refs table
  - resource: crates/singularrag-core/src/lang.rs
    title: Reference tags from code
  - resource: crates/singularrag-core/src/doc.rs
    title: Mentions in documents
  - resource: crates/singularrag-core/src/schema.rs
    title: Table mentions and foreign keys
  - resource: crates/singularrag-core/src/graph.rs
    title: Joins refs to definitions by name
  - resource: crates/singularrag-core/src/blast.rs
    title: Blast radius over refs
---
A ref is one row in `refs`: the mentioning `file_id`, a `name` and a `line`. Refs come from tree-sitter reference tags, from documents (a code span holding one identifier, a wiki link, the file stem of a relative link), from code that names a table (a property a method is called on, or a word in table position in a string) and from foreign keys. A ref names no particular definition: it joins to symbols by `name`, and in the ranking graph a name defined in several files splits its weight between them. That join gives the referencing files of a symbol, the edges PageRank runs on, the blast radius and the `referenced_by` list behind the files named on a map header.

## Related

- [Symbol](symbol.md): what a ref points at by name
- [Hop](hop.md): one step along refs
- [Reason](reason.md): where referencing files are reported
- [Extraction](../components/extraction.md): produces refs
- [Ranking](../components/ranking.md): builds edges from them
