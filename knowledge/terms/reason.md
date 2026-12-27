---
type: Term
title: Reason
description: The stored explanation of why a tool call returned a symbol
status: draft
sources:
  - resource: crates/singularrag-core/src/rank.rs
    title: The Reasons struct
  - resource: crates/singularrag-core/src/engine.rs
    title: Stores reasons with each item
  - resource: crates/singularrag-core/src/map.rs
    title: What the map text shows
  - resource: ui/src/lib/reasons.ts
    title: Turns reasons into sentences
---
A reason set records why a symbol was returned: for `repo_map`, its score, the PageRank of its file, the seeds, up to five referencing files, and flags or names for a pin, a full-text hit, a note, semantic closeness, entities, themes and `implements` links. The other tools score by position and fill only the fields that apply. Each recorded retrieval item stores it as `reasons_json`. The UI turns the fields into fixed sentences, so it states no reason that the data does not hold. The map text carries no scores and no reason set; a file header names up to two other files that reference its served symbols, and every note on a shown file or symbol is printed.

## Related

- [Seed](seed.md): one kind of reason
- [Retrieval](retrieval.md): where reasons are stored
- [Ref](ref.md): the source of referencing files
- [Ranking](../components/ranking.md): sets it
- [HTTP API](../interfaces/http-api.md): serves it to the page
