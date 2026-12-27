---
type: Term
title: Freshness
description: Whether the index matches the files on disk, as stated on the first line of a tool response
status: draft
sources:
  - resource: crates/singularrag-core/src/map.rs
    title: The header line
  - resource: crates/singularrag-core/src/index.rs
    title: Stale count and index_version
  - resource: crates/singularrag-core/src/engine.rs
    title: Inline refresh and header segments
---
Freshness is the state of the index as the first line of a tool response reports it: `fresh`, or `STALE: N files changed since index`. A `repo_map` call first refreshes the index for up to two seconds, and N counts the files due for indexing that it did not reach; when another process holds the index lock, N counts the new and modified files, not the deleted ones. The line adds `entities: N pending` while sections wait in the extraction queue, `models: unavailable` after a model call fails and `embeddings: rebuilding` while vectors are rebuilt. It also names the first six characters of `index_version`, a hash over the path and content hash of every indexed file.

## Related

- [Retrieval](retrieval.md): records the index version and stale count
- [Section](section.md): what waits in the extraction queue
- [Budget](budget.md): the other limit on a map
- [Map](../components/map.md): prints it
- [Indexer](../components/indexer.md): counts what is left to index
