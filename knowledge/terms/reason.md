---
type: Term
title: Reason
description: The stored explanation of why a ranked symbol scored as it did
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
A reason set is the record of what contributed to a symbol's rank: its score, the PageRank of its file, the seeds, up to five referencing files, and flags or names for a pin, a full-text hit, a note, semantic closeness, entities, themes and implemented processes. Each recorded retrieval item stores it as `reasons_json`. The UI turns the fields into fixed sentences, so it states no reason that the data does not hold. The map text carries no scores and no reason set; it shows only the referencing files on each file header and the matching notes.

## Related

- [Seed](seed.md): one kind of reason
- [Retrieval](retrieval.md): where reasons are stored
- [Ref](ref.md): the source of referencing files
