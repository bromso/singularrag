---
type: Term
title: Hop
description: One step from a symbol or an entity to the things directly connected to it
status: draft
sources:
  - resource: crates/singularrag-core/src/blast.rs
    title: Blast radius depth
  - resource: crates/singularrag-core/src/trace.rs
    title: Reference chains
  - resource: crates/singularrag-core/src/walks.rs
    title: Default hops of a connection walk
  - resource: crates/singularrag/src/walk.rs
    title: Connection walk graders
  - resource: crates/singularrag-core/src/knowledge.rs
    title: Step hop of the entities tool
---
A hop is one step of a traversal. From a symbol it follows refs: the first hop of a blast radius reaches the files that mention its name, and each later hop reaches further files that mention any symbol defined in the files of the hop before, up to `MAX_DEPTH` (3). From an entity, a connection walk reaches the sections that mention it and the entities related to it. A connection walk sets `hops`, 2 by default, and `trace_path` searches for a chain of at most 6 hops. The `entities` tool also takes one hop from a matched role or system to at most five processes whose steps use it.

## Related

- [Ref](ref.md): the edge a symbol hop follows
- [Step](step.md): what links roles and systems to processes
- [Section](section.md): what an entity hop reaches
- [Journeys](../components/journeys.md): the processes a hop reaches
- [Knowledge layer](../components/knowledge-layer.md): matches entities for the `entities` tool, whose step hop the seeds of `repo_map` do not take
- [Walks](../components/walks.md): a connection walk's bound
