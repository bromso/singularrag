---
type: Term
title: Section
description: A document symbol with body text, which full-text search matches and the knowledge layer extracts from
status: draft
sources:
  - resource: crates/singularrag-core/src/doc.rs
    title: Document symbols, bodies and heading depth
  - resource: crates/singularrag-core/src/index.rs
    title: Writes bodies and queues them
  - resource: crates/singularrag-core/src/knowledge.rs
    title: Extraction queue and extraction fixtures
---
A section is a symbol of kind `section`, `document` or `element` whose body text is stored in `sections_fts`. A Markdown or HTML heading gives a `section`, an HTML `id` gives an `element`, and every document has one `document` symbol named by its file stem. Markdown headings below level three fold into their parent, fenced code blocks and front matter are left out of the body, and an HTML heading's body is its heading text. Each non-blank body is queued for the knowledge layer, which embeds the whole body and extracts entities from it in parts of at most 6,000 characters. Walk gold and extraction fixtures name a section as `path::name`, where the name of a `section` is its heading text.

## Related

- [Symbol](symbol.md): the row a section is
- [Step](step.md): extracted from a section that describes a process
- [Seed](seed.md): how a matching section raises its file
- [Extraction](../components/extraction.md): produces sections
- [Knowledge layer](../components/knowledge-layer.md): extracts from them
