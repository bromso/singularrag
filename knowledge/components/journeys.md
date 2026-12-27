---
type: Component
title: Journeys
description: Stores a process as ordered steps with roles and systems, and derives the code that implements each step.
status: draft
resource: crates/singularrag-core/src/journeys.rs
tags: [ollama]
sources:
  - resource: crates/singularrag-core/src/knowledge.rs
    title: Runs the steps prompt and applies its answer
  - resource: crates/singularrag-core/src/models.rs
    title: The steps prompt and its limits
  - resource: crates/singularrag/src/serve/queries.rs
    title: The processes read model
  - resource: docs/superpowers/specs/2026-09-24-singularrag-journeys-design.md
    title: Journeys design
---
A process is an entity of type `process`, and its journey is the ordered list of steps that sections document for it. Each step has a text and the section that states it, and can have a role and systems it touches.

The step rows are stored. The links from a step to code are not: they are derived each time they are read, so they cannot outlive the code they point to.

## Responsibility

Attach a steps answer to a process, read the steps back in order, and find the code that implements each one.

## Interface

- `apply_steps(conn, symbol_id, hash, answer)`: replaces one section's steps and returns `AppliedSteps`.
- `steps_for_process(conn, process_id)` and `systems_for_step(conn, step_id)`: the stored rows.
- `load_code_index(conn)`: the code symbols a link can name, built once per request.
- `implemented_by(conn, index, step, systems, limit)`: the `CodeLink`s of a step and how many were cut.
- `process_steps(conn, index, process_id)`: the `StepView` list with roles, systems, section and links.
- `render_steps(process_steps, out)`: one line per step for the `entities` tool.

The `entities` tool prints all steps of a matched process, with the first link of each and a count of the rest. `GET /api/processes` and the entity detail route serve at most 30 steps per process with their links. The [knowledge layer](knowledge-layer.md) also turns the system-name links among each step's first `LINK_LIMIT` into `implements` seeds for `repo_map`; mention links seed nothing.

## Depends on

- The [knowledge layer](knowledge-layer.md): it runs the steps prompt, for a section whose own entity extraction contains a `process`, and calls `apply_steps` with the answer.
- `symbols`, `refs` and the `steps` and `step_systems` [tables](../schemas/index-tables.md).
- `norm_name` for matching process, role and system names.

## Invariants

- The process name of a steps answer wins over the type the entity prompt gave. It resolves to a `process` entity of the section, else to an entity of that name anywhere, retyped `process`, else to a new one; in the last two cases the section gains a mention of it. Only an empty name discards the answer.
- Applying steps first removes the section's previous steps, so applying twice gives the same steps.
- A role or system resolves among the section's own entities, preferring the expected type and accepting any. Every role's text is kept in `role_text`, with no `role_id` when unresolved; an unresolved system is dropped.
- A step with empty text is dropped, and an answer keeps at most `MAX_STEPS` (30).
- Steps are ordered by the start line of their section and then by their ordinal, without regard to file. `process_steps` renumbers them from 1. Hazard: the steps of a process documented in several files interleave by line number, so the numbered order can be wrong while looking authoritative.
- A step's links start with code that its section mentions: a code symbol in another file whose name is referenced within the section's lines. These are ordered by path and name.
- Then come symbols that a system of the step names. The system name, lowercased with everything but letters and digits removed, must equal one or more consecutive tokens of the symbol name or file stem. `okta` matches `oktaClient` and does not match `tokta`.
- A system name under `MIN_SYSTEM_CHARS` (3) matches nothing.
- System matches are ordered by the number of other files that reference the name, most referenced first, then by path and name.
- A step has at most `LINK_LIMIT` (3) links, and the count of the rest is kept.
- Sections, documents, elements and CSS rules are never links. Config keys, tables and columns can be.
- The code index reads the whole store and applies neither `map.toml` excludes nor the support-file rule of [ranking](ranking.md), so a link can name a test or an excluded file. Hazard: the code shown as implementing a step may be a test of it, or a file the person has excluded from the map.
- Steps are deleted with their section. A process entity stays while any section mentions it, with or without steps.

## Related

- [Knowledge layer](knowledge-layer.md): extracts the steps
- [Ranking](ranking.md): raises implementing files
- [Index tables](../schemas/index-tables.md): `steps` and `step_systems`
- [Step](../terms/step.md): one row of a process
- [Hop](../terms/hop.md): from a role or system to a process
- [Section](../terms/section.md): what documents a step
- [Seed](../terms/seed.md): how linked code raises its file
- [HTTP API](../interfaces/http-api.md): the processes route
- [MCP tools](../interfaces/mcp-tools.md): steps in `entities`
- [Walks](walks.md): process walks grade it
- [Tables as symbols](../decisions/tables-as-symbols.md): how a step reaches a table
