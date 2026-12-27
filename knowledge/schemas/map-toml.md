---
type: Schema
title: map.toml
description: The authored file of pins, excludes, notes, boundaries and deny patterns that lives with a workspace and is meant to be committed.
status: draft
resource: crates/singularrag-core/src/config.rs
sources:
  - resource: crates/singularrag-core/src/engine.rs
    title: annotate and the reload on change
  - resource: crates/singularrag/src/serve/routes.rs
    title: The write from the page
  - resource: crates/singularrag-core/src/rank.rs
    title: Pins and notes as ranking seeds
---
`.singularrag/map.toml` holds what a person or an agent says about a workspace that the files do not: what to rank up, what to leave out, what a file or symbol is for, which files belong together and what must never be read. It is meant to be committed.

The file is optional. A missing file is an empty one.

## Shape

```toml
# Managed by singularrag serve. Hand edits and comments between sections are kept; a comment inside an entry the page rewrites is not.

[[pin]]
path = "src/auth/session.ts"
symbol = "createSession"       # optional

[[exclude]]
path = "src/legacy/"           # a trailing slash means the whole directory

[[note]]
path = "src/auth/session.ts"
symbol = "createSession"       # optional
text = "Sessions are minted here."
by = "agent"                   # by, session and at: agent notes only
session = "mcp:claude-code:4211:1798337310890"
at = "2026-12-27T10:00:00Z"

[[boundary]]
name = "auth"
paths = ["src/auth/", "src/http/middleware.ts"]

[deny]
extra_patterns = ["*.snap"]
```

- `pin`: a `path` and optionally a `symbol`. Ranking boosts the file; a symbol on a pin does not narrow that.
- `exclude`: a `path`, matched exactly, or as a prefix when it ends with `/`. A `symbol` is accepted and ignored: the whole file is excluded.
- `note`: at most one human and one agent note per file or symbol. `text` is one paragraph of at most 300 characters.
- `boundary`: a unique, non-empty `name` and a list of `paths`.
- `deny.extra_patterns`: globs added to the built-in list (`.env*`, `*.pem`, `*.key`, `id_rsa*`, `*.p12`, `*.pfx`, `.npmrc`, `.netrc`, `*.tfstate`, `secrets/`, `credentials*`). A pattern matches at any depth below a root; one ending in `/` matches everything under that directory.

A write is refused unless every path is relative to the workspace, with forward slashes, no leading `/` or `./` and no `..`. In a named workspace each starts with a root name; see [workspace.toml](workspace-toml.md).

## Written by / Read by

Two paths write it, both through `MapConfig::save_atomic`:

- the page, with `PUT /api/map` ([HTTP API](../interfaces/http-api.md)), which replaces all five sections;
- the `annotate` tool ([MCP tools](../interfaces/mcp-tools.md)), which adds, replaces or removes the agent's note on one target.

People also edit it by hand. It is read by:

- the engine, at open and again before a refresh when the modification time has changed;
- `GET /api/map`, `/api/graph` and `/api/blast`, on each request;
- the indexer, for the deny patterns;
- [ranking](../components/ranking.md): pinned files and files whose notes match the query are seeds, a matching symbol note raises its symbol, and excluded files leave the graph;
- the map and `find_symbol`, which print notes;
- `find_symbol`, `trace_path`, `changed`, the graph and the blast radius, which leave out excluded files;
- the page, which draws boundaries. Ranking does not read them.

`exclude` does not stop indexing, and `entities` and `GET /api/tree` still show excluded files.

## Invariants

- A write edits the existing document with `toml_edit`. Keys and tables that singularrag does not own survive, and so does the comment above the first entry of a section. The five owned sections are written afresh, so other comments and unknown keys inside them are lost, even in entries that did not change.
- The write goes to `map.toml.tmp` and is renamed over the file, so a reader never sees half a file. Hazard: every writer uses that one temporary name, so two writers at once can overwrite or rename away each other's temporary file, which loses one write or fails it.
- `by` is absent or `"agent"`, and `session` and `at` are present exactly when it is `"agent"`.
- `annotate` never changes a human note.
- Validation runs when singularrag writes, not when it reads. A file edited by hand is only parsed, and in a named workspace also checked for root names, which makes the engine refuse to work until they are right. A write validates the whole document, so an invalid entry added by hand also makes `annotate` fail. The exception is a removal that finds no note of the agent's: it writes nothing, so the document is not validated and the call succeeds. The target is still checked first: a path that is not an indexed file, or a symbol not defined in it, is an error.
- Through either write path `deny.extra_patterns` only grows. The built-in patterns cannot be removed at all.
- `PUT /api/map` can guard against a concurrent change: the client sends the `version` it read, the file's modification time in milliseconds, and gets 409 if it moved. The check and the write are not one atomic step. `annotate` takes no version: it rereads the file when the modification time has moved and then writes.

## Related

- [Ranking](../components/ranking.md): how pins, notes and excludes act
- [HTTP API](../interfaces/http-api.md): the page's read and write
- [MCP tools](../interfaces/mcp-tools.md): `annotate`
- [workspace.toml](workspace-toml.md): the other file in `.singularrag/` that a person writes
- [Seed](../terms/seed.md): what a pin or a note adds to the ranking
- [Indexer](../components/indexer.md): reads the deny patterns
