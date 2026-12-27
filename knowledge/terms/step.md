---
type: Term
title: Step
description: One ordered action of a process, with its role, its systems and the section that documents it
status: draft
sources:
  - resource: crates/singularrag-core/src/store/schema.rs
    title: The steps and step_systems tables
  - resource: crates/singularrag-core/src/knowledge.rs
    title: Extraction stages
  - resource: crates/singularrag-core/src/journeys.rs
    title: Ordering and implemented-by links
---
A step is one row in `steps`: a process entity, an ordinal, the text of the action, a role and the section that documents it, with the systems it touches in `step_systems`. A second model prompt extracts steps from a section whose entity extraction names a `process`. A process's steps are ordered by the start line of their section and then by ordinal, without regard to file, and are numbered in that order. Hazard: when several files document one process, their steps interleave by line number and the order shown can be wrong. Each step shows at most `LINK_LIMIT` (3) implemented-by links to code, derived when read and never stored: code that the section mentions comes first, then code whose name or file stem matches a system.

## Related

- [Section](section.md): where a step is documented
- [Hop](hop.md): from a role or system to a process
- [Seed](seed.md): how implemented-by code raises its file
- [Journeys](../components/journeys.md): stores and reads steps
