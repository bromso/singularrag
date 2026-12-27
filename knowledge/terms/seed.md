---
type: Term
title: Seed
description: Extra starting weight the ranking gives a file because the query, the caller or the configuration points at it
status: draft
sources:
  - resource: crates/singularrag-core/src/rank.rs
    title: Personalisation boosts and reasons
  - resource: crates/singularrag-core/src/knowledge.rs
    title: Entity, vector and theme seeds
  - resource: crates/singularrag-core/src/engine.rs
    title: Turns the models off
---
A seed is extra weight on a file in the personalisation vector of PageRank, above the weight of 1 that every file starts with. Focus files, pinned files, full-text hits on symbol names or section text and matching notes add seeds without a model. The knowledge graph adds them for entities that the query or the caller names and, through `implements` links, for code whose name or file stem matches a system in a matched process. A local model adds them for sections near the query embedding, for entities near it and for themes the caller passes. In `repo_map`, each ranked symbol lists the seeds of its file in its reasons, and `--no-models` on `eval` and `walk` withholds every seed that needs a model.

## Related

- [Reason](reason.md): records which seeds applied
- [Budget](budget.md): limits how much of the ranking is served
- [Step](step.md): the source of `implements` links
- [Ranking](../components/ranking.md): applies seeds
- [Knowledge layer](../components/knowledge-layer.md): builds them from a query
