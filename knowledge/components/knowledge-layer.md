---
type: Component
title: Knowledge layer
description: Embeds document sections, extracts entities, relations and steps with a local model, and matches them to queries.
status: draft
resource: crates/singularrag-core/src/knowledge.rs
tags: [ollama]
sources:
  - resource: crates/singularrag-core/src/models.rs
    title: Ollama client, prompts, limits and timeouts
  - resource: crates/singularrag-core/src/engine.rs
    title: The tick budget and the query-time calls
  - resource: crates/singularrag/src/actor.rs
    title: When ticks run
  - resource: crates/singularrag-core/src/workspace.rs
    title: The models settings
  - resource: docs/superpowers/specs/2026-09-23-singularrag-knowledge-design.md
    title: Knowledge design
---
The knowledge layer turns the bodies of document sections into vectors, entities, relations and process steps. The indexer only queues a section. A background tick works the queue with a model, and everything else in the index is usable while it does.

The same module answers the read side: which entities a query names or is near, the seeds they give the [ranking](ranking.md), and the block the `entities` tool prints.

## Responsibility

Drain `extract_queue` without losing or repeating model work, keep the entity graph consistent with the sections that state it, and match it to a query.

## Interface

- `queue_section(conn, symbol_id, body)`: the indexer's call, inside its transaction.
- `tick(store, models, budget, should_yield)`: one background step, returning `KnowledgeTick`.
- `load_extraction_json(store, models, json)`: applies a checked-in extraction, keyed by `path::name`, as a tick would.
- `delete_for_symbols(conn, file_id)`: removes what a file's sections stated.
- `pending(store)`, `failed_sections(store)`, `norm_name(s)`, `squeeze_ws(s)`.
- `seeds_for(...)`: the `Seeds` of one `repo_map` call.
- `match_entities(...)` and `render_entities(hits)`: the `entities` tool.

A queue row is at `stage` 0 (entities to extract) or 1 (steps to extract). A tick embeds up to `EMBED_PER_TICK` (50) queued sections, then works up to `EXTRACT_PER_TICK` (5) rows at stage 1 and up to 5 at stage 0. A section whose extraction names a `process` moves to stage 1 for the [journeys](journeys.md) prompt; any other leaves the queue.

The engine gives a tick `KNOWLEDGE_TICK_BUDGET` (20 s). The actor re-ticks at once while sections remain and the last tick made progress or was interrupted by a waiting call, and met no outage, and otherwise waits 30 s.

## Depends on

- Ollama over HTTP: `/api/embed`, `/api/generate` and `/api/tags`.
- The settings `ollama`, `extract` and `embed` under `[models]` in `workspace.toml`, which default to `http://127.0.0.1:11434`, `qwen2.5:7b-instruct` and `nomic-embed-text`. `SINGULARRAG_OLLAMA_URL` overrides the URL.
- The [store](store.md) for the queue, the three caches and the vector [tables](../schemas/index-tables.md).

## Invariants

- Only the actor, which `serve` and `mcp` run, ticks the queue. One-shot commands never tick.
- `eval` and `walk` can load a checked-in extraction.
- A one-shot command that ranks or matches entities still embeds the query when the index has vectors, unless `--no-models` is given.
- Under `mcp` the actor learns of pending sections from a call that refreshes, so extraction starts after the first one.
- Section text, path and heading, entity and relation texts, queries and themes are sent to the configured Ollama URL, on this machine by default, and the code names no other address. The client leaves proxy variables in force, so a proxy in the environment can carry them elsewhere. An `api` value in `[models]` is refused with a config error.
- A model outage is not an error of the tick: it is stored as `models_error` in `meta`, ends the tick and leaves unfinished rows queued. A failed vector for a process that a steps answer created is only logged.
- A generation that answers something other than JSON twice, times out or returns HTTP 5xx costs the row one attempt, and the tick continues.
- At `MAX_ATTEMPTS` (3) the row is no longer pending.
- Each stage counts its own attempts.
- A failed embed call for a section or an extraction is an outage, not an attempt.
- A stage-0 row is extracted only once its section has a vector. A tick whose section embedding fails ends before either stage, so a failing embed model blocks new extraction.
- Each request in a tick has `TICK_TIMEOUT` (120 s) and no retry on a timeout; a query-time call has 30 s and one retry.
- A tick claims rows with `claimed_at_ms` before any model call, so two processes do not do the same work. A claim older than `CLAIM_STALE_MS` (600 s) can be taken over.
- Model calls of a tick run outside transactions. The extraction, its new vectors and the queue change of one section commit together, and so do steps and the removal of the row.
- Extraction and steps answers are written to their caches as soon as they parse.
- `extraction_cache` and `steps_cache` are keyed by `<extract model>:<hash of the section body>`, not by prompt, path or heading. A changed prompt re-extracts nothing that is cached, and identical bodies in different files share one answer.
- A tick records the extract model in meta `extract_model`. The first model seen adopts the answers whose key has no model part: those cached before the key existed, or loaded from a checked-in extraction when no model was known. A different model queues every section with a body again and asks for its own answers; the earlier model's answers stay cached.
- `load_extraction_json` caches under the configured extract model, else the recorded one, else with no model part.
- Section vectors are cached by body hash and embedding model. Entity and relation vectors are not cached.
- After a store rebuild, the cached extraction and steps answer of an unchanged section is reused without a model call if it still parses. Embedding is not free: entity and relation descriptions are embedded again, and because `embed_dim` went with `meta`, a cached section vector is used only once a dimension is recorded, so the first embed batch after a rebuild (up to `EMBED_PER_TICK` sections) calls the model although its vectors are cached.
- A model receives `squeeze_ws` of the body. The hash and full-text search use the stored body.
- Text over `MAX_PART_CHARS` (6000) is extracted in parts whose answers are merged.
- Applying an extraction replaces what that section said before: its mentions, relations and steps.
- Entities are one per `norm_name`: lowercase, single spaces, with trailing `. , ; : ! ?` trimmed.
- An unknown entity type becomes `concept`.
- A new `process` answer upgrades a stored entity of any other type, and no other type replaces a stored one.
- Within one extraction answer the first name and type of a `norm_name` win.
- An entity that no section mentions is deleted with its vector and relations.
- A different embedding model or dimension clears the vectors, the knowledge rows and `embedding_cache` and queues every section with a body again. `extraction_cache` and `steps_cache` are kept.
- A load that meets such a difference refuses instead of rebuilding.
- A query matches an entity by name without a model: a whole-word phrase or token of at least three characters that is not a stopword. An explicit argument must equal the name after `norm_name`. By vector, up to `ENTITY_K` (10) entities at `ENTITY_MIN_SIM` (0.5) or closer match.
- Only the `entities` tool follows a matched role or system to the processes that use it, at most `VIA_STEP_MAX` (5). `repo_map` seeds do not.

## Related

- [Journeys](journeys.md): steps and implemented-by links
- [Ranking](ranking.md): reads the seeds
- [Store](store.md): the caches
- [Index tables](../schemas/index-tables.md): the queue and the knowledge rows
- [Section](../terms/section.md): what is queued
- [Seed](../terms/seed.md): what a match gives the ranking
- [Hop](../terms/hop.md): from a role or system to a process
- [Indexer](indexer.md): queues the sections
- [MCP tools](../interfaces/mcp-tools.md): `entities`
- [workspace.toml](../schemas/workspace-toml.md): the models and their address
- [Re-extract a corpus](../runbooks/re-extract-a-corpus.md): draining the queue
