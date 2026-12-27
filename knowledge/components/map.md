---
type: Component
title: Map
description: Renders ranked symbols into the budgeted repo_map text and defines the header line that tool responses start with.
status: draft
resource: crates/singularrag-core/src/map.rs
sources:
  - resource: crates/singularrag-core/src/engine.rs
    title: repo_map and the recording of retrievals
  - resource: crates/singularrag-core/src/rank.rs
    title: The ScoredSymbol list that is rendered
  - resource: crates/singularrag-core/src/config.rs
    title: Notes
---
The map is the text `repo_map` returns: a header line, the served symbols grouped under their files with a line number and a signature each, and a footer that counts what was shown. It is what an agent or a person reads in place of the files.

The module is pure text rendering. The engine refreshes the index, asks the [ranking](ranking.md) for an order, calls the map to fit and render it, and records the result.

## Responsibility

Render as much of a ranking as a token budget allows, and state on one line how current the index and the knowledge layer are.

## Interface

- `clamp_budget(b)`: keeps a budget between `MIN_BUDGET` (64) and `MAX_BUDGET` (8192). `DEFAULT_BUDGET` is 1024.
- `render(items, n, notes)`: the body for the first `n` items.
- `fit(items, budget, notes)`: the number of items whose body fits, found by binary search.
- `freshness_line(index_version, git_head, stale, extras)`: the first line without a retrieval id. `annotate` answers with it.
- `header(..., retrieval_id)`: the same line with `retrieval r_NNNNNN`. `repo_map`, `find_symbol`, `entities`, `trace_path` and `changed` use it.
- `footer(served, total, recorded)`: the count line.
- `Extras`: `pending`, `models_unavailable` and `rebuilding`.

The header line reads, in this order: `# singularrag`, `index` with six characters of `index_version`, `HEAD`, then `fresh` or `STALE: N files changed since index`, then `entities: N pending`, `models: unavailable` and `embeddings: rebuilding` when each applies, then the retrieval id. `HEAD` is seven characters of the commit, `none` without one, and the whole per-root string in a workspace with named roots.

A file header is `path:`, followed when other files reference its served symbols by `← a, b +N`. A row is the line number and the signature. A note is an indented `note:` or `note (agent):` line.

The footer is `# N of M symbols shown`. When symbols are cut it adds how many ranked below the budget, how many of those were recorded, and how to widen the call.

## Depends on

- The [ranking](ranking.md) for the ordered `ScoredSymbol` list.
- `approx_tokens`: characters divided by four, rounded up.
- The notes of `map.toml`.
- The engine for refresh, `Extras` and the `retrievals` rows.

## Invariants

- The map prints paths, line numbers, signatures and notes, and reads no body. The cut that keeps bodies, comments and string literals out of a code signature happens in [extraction](extraction.md), so a signature is printed as stored.
- A schema column's signature includes its default value, a section's signature is its heading line, and a note is free text. These reach the reader as written. Hazard: a default literal or a trailing Prisma comment in a schema file is therefore handed to an agent, although a code signature would have dropped it.
- The text carries no score and no reason set. The referrer suffix on a file header is the one thing drawn from `reasons`.
- The referrer suffix sits on the file header, not on rows, because a suffix per row costs a budget far more symbols. It names two files, strongest first, and leaves out the file itself.
- Files appear in the order of their best item and rows within a file in line order.
- A file note sits under the file header and a symbol note under the first row of that name, the person's before the agent's. Every note on a shown file or symbol is printed, whether or not the query matches it.
- The budget covers the body, notes and file headers included, and not the first line or the footer.
- When anything ranks, at least one symbol is served, even over the budget: a long note must not produce an empty map.
- `fit` assumes that the rendered length grows with the item count. A change to `render` that shortens the text as items are added breaks the search.
- `repo_map` records one retrieval with every served item and at most `CUT_RECORDED` (25) of the cut ones.
- The retrieval records the clamped budget, not the requested one.
- When symbols are cut, the footer states both the number cut and the number recorded.
- The retrieval and its items commit in one transaction.
- Each item copies `path`, `name`, `line_start`, rank, score, the served flag and `reasons_json`, so the record stays readable after a re-index replaces the symbols.
- The retrieval is written before the header is built, because the header names its id.
- A segment of `Extras` appears only when it applies. `repo_map` and `entities` also add `models: unavailable` when their own query-time embedding fails, without writing that to `meta`.

## Related

- [Ranking](ranking.md): the order that is rendered
- [Budget](../terms/budget.md): the limit
- [Freshness](../terms/freshness.md): the first line
- [Retrieval](../terms/retrieval.md): what is recorded
- [Reason](../terms/reason.md): stored with each item, not printed
- [MCP tools](../interfaces/mcp-tools.md): `repo_map` returns this text
- [HTTP API](../interfaces/http-api.md): `POST /api/query` renders it for the query panel, which shows the recorded retrieval
- [map.toml](../schemas/map-toml.md): the notes printed with it
- [Walks](walks.md): locate walks read what it served
