---
type: Interface
title: HTTP API
description: The routes under /api that `singularrag serve` offers its own page, with their parameters, payloads and access checks.
status: draft
resource: crates/singularrag/src/serve/mod.rs
sources:
  - resource: crates/singularrag/src/serve/routes.rs
    title: Parameters, status codes and the map write
  - resource: crates/singularrag/src/serve/queries.rs
    title: The payload structs
  - resource: crates/singularrag/src/serve/auth.rs
    title: Token and host checks
  - resource: crates/singularrag/src/serve/events.rs
    title: The event stream
  - resource: ui/src/api/client.ts
    title: The only client
---
`singularrag serve` refreshes the index for up to 2 seconds (files left over are counted in `stale_count`), listens on `127.0.0.1` and serves the UI and a JSON API under `/api`. It prints one line to stdout, `http://127.0.0.1:<port>/#token=<token>`, and opens it in a browser. `--port` picks the port (default: any free one) and `--no-open` skips the browser. Hazard: nothing indexes the files left over until a file changes or `POST /api/query` runs, so a large fresh workspace is served incomplete, and only `stale_count` says so.

The routes read the index through a read-only connection; `GET /api/passage` also reads one indexed file from disk. Two of them change something: `PUT /api/map` edits `map.toml`, and `POST /api/query` records a retrieval. While the server runs, a file watcher refreshes the index and the engine works the extraction queue.

## Contract

### Access

Every `/api` request needs a `Host` of `127.0.0.1:<port>` or `localhost:<port>`, else 403, and then `Authorization: Bearer <token>`, else 401. The token is 32 random bytes in hex, made anew each run; the page reads it from the URL fragment. Only `/api/events` also accepts `?token=`, because `EventSource` cannot set headers. `/api` responses carry `Cache-Control: no-store` and no CORS headers. `GET /` and `GET /assets/{path}` serve the embedded page without these checks, the page with `no-cache` and the assets as `immutable` for a year.

Errors are `{"error": …}`, sometimes with `field`: 404 for an unknown `/api` path, 503 when the database is busy, 500 for other engine errors, except `POST /api/query`, which answers 503 for all of them. `PUT /api/map` and `POST /api/query` need `Content-Type: application/json`, else 415. Bodies and parameters that the framework cannot parse get a plain-text 4xx.

### Index routes

| Route | Parameters | Answer |
| --- | --- | --- |
| `GET /api/health` | | `{"ok": true}` |
| `GET /api/status` | | `index_version`, `git_head`, `indexed_at_ms`, `stale_count`, `lock_timeout`, `foreign_indexing`, `indexing`, `files {indexed, skipped}`, `roots [{name, path, git_head}]`, `entities_pending`, `models_unavailable`, `embeddings_rebuilding`; `stale_count`, `lock_timeout`, `foreign_indexing` and `indexing` describe the startup and watcher refreshes only |
| `GET /api/tree` | | indexed files `[{path, lang, skipped_reason, symbols}]`; a symbol is `{id, name, kind, line_start, line_end, signature, refs}`, `refs` being present only on a `column` with references |
| `GET /api/skipped` | | `[{path, reason}]`: skipped files, then sections whose extraction failed for good, as `path::name` |
| `GET /api/graph` | | `{index_version, nodes [{path, symbols, lang}], edges [{src, dst, weight, names}]}`; `src` and `dst` index into `nodes` and `names` is how many distinct names the edge carries; excluded files are absent |
| `GET /api/blast` | `path`, `symbol`, both required (400) | `{root {path, symbol}, files [{path, depth, via}], truncated}`; depth 3 and 200 files at most, `truncated` being `null`, `depth` or `files`; 404 for an unknown symbol |
| `GET /api/passage` | `path`, `name`, `line` (the symbol's first line), all required (400) | the symbol's text as on disk: `{path, name, kind, parts, tokens, truncated, total_lines}`, a part being `{type: "text", line_start, line_end, text}` or `{type: "gap", name, line}` for a subsection's place; or `{unavailable}` with `changed`, `not_indexed` or `withheld`, still 200; see [passage](../components/passage.md) |

### Retrieval routes

| Route | Parameters | Answer |
| --- | --- | --- |
| `GET /api/retrievals` | `limit` (default 50, 1..200), `before` (an id) | newest first: `[{id, session_key, session_label, tool, query, focus_files, budget, limit_n, index_version, git_head, stale_count, created_at_ms, served, cut}]` |
| `GET /api/retrievals/{id}` | | the same fields and `items [{rank, symbol_id, path, name, line_start, score, served, reasons}]`; 404 if absent |
| `POST /api/query` | body `{query, budget?}` | runs `repo_map` and answers `{retrieval_id, served, cut}` |

`query` is 1 to 2000 characters after trimming, else 422, and `budget` is clamped as in `repo_map`. The retrieval has the session key `serve`, labelled `UI`. Every engine error is a 503. The page reads the served rows from `GET /api/retrievals/{id}`; the map text itself is not returned.

`cut` differs between routes. From `POST /api/query` it is every ranked symbol that was not served. In `GET /api/retrievals` and `GET /api/retrievals/{id}` it counts the recorded rows only, at most 25.

### Knowledge routes

| Route | Parameters | Answer |
| --- | --- | --- |
| `GET /api/entities` | | `{entities, relations, mentions, truncated}`: the 500 most mentioned entities and only the relations and mentions among them |
| `GET /api/entities/search` | `q`, 1 to 2000 characters (422) | `{entities}`: up to 20, the exact name first, then prefix matches; no model call |
| `GET /api/entities/{id}` | | `{entity, relations, mentions, steps}`, uncapped except `steps` (30, `null` unless a process); 404 if absent |
| `GET /api/processes` | `q` (name substring, ASCII case ignored), `role` (exact), `offset`, `limit` (default 50, 1..200) | `{processes, total, offset, limit}`, by name, each with at most 30 steps |

An entity is `{id, name, type, description, mentions}`, a relation `{id, src, dst, description, symbol_id, path, name, src_name, dst_name}` and a mention `{entity_id, symbol_id, path, name}`. A process is `{id, name, description, roles, steps}` and a step `{ordinal, text, role, systems [{id, name}], section {symbol_id, path, name, line}, code [{symbol_id, path, name, line, via}], more_code}`, where `via` is `"mention"` or `{"system": name}`. See [Journeys](../components/journeys.md). With `role`, steps are built for every process that matches `q` before paging.

### Map routes

`GET /api/map` returns [`map.toml`](../schemas/map-toml.md) as `{pin, exclude, note, boundary, deny, version}`, with empty lists present and `deny` as `{"extra_patterns": []}`. `version` is the file's modification time in milliseconds, 0 without a file.

`PUT /api/map` takes the same sections and an optional `expected_version`, and answers with the new document. The body replaces all five sections, so a `pin`, `exclude`, `note` or `boundary` left out is emptied; leaving out `deny` is a 422 once the file holds extra patterns. A stale `expected_version` is 409 `{error, field, current}`; without one the write goes through. An invalid path, note or boundary, or a removed deny pattern, is 422 `{error, field}`. In a named workspace a path that does not start with a root name is also 422 `{error, field}`, and nothing is written.

### Events

`GET /api/events` is a server-sent event stream with a keep-alive every 15 seconds. It carries no rows; the client refetches.

- `change`, `{"max_retrieval_id": n}`: another connection wrote to the database, checked every 250 ms.
- `freshness`, the `status` payload: a refresh by the file watcher started or ended.

## Example

`GET /api/tree` with `Authorization: Bearer $TOKEN`, cut to one file and two of its symbols:

```json
[{"path": "prisma/schema.prisma", "lang": "prisma", "skipped_reason": null, "symbols": [
  {"id": 24, "name": "website", "kind": "table", "line_start": 18, "line_end": 28,
   "signature": "table website (4 columns, model Website)"},
  {"id": 28, "name": "website.user_id", "kind": "column", "line_start": 22, "line_end": 22,
   "signature": "String? @map(\"user_id\") @db.Uuid", "refs": ["user"]}
]}]
```

## Related

- [Map](../components/map.md): what `POST /api/query` renders
- [Journeys](../components/journeys.md): processes and code links
- [map.toml](../schemas/map-toml.md): the document behind `/api/map`
- [Retrieval](../terms/retrieval.md): the rows the rail lists
- [CLI](cli.md): the `serve` command
- [MCP tools](mcp-tools.md): the same index for an agent
- [workspace.toml](../schemas/workspace-toml.md): the roots in `status`
- [Knowledge layer](../components/knowledge-layer.md): the entities
- [Walks](../components/walks.md): grades the same queries
- [Reason](../terms/reason.md): shown per retrieved item
- [The person is the user](../decisions/the-person-is-the-user.md): whom the page serves
