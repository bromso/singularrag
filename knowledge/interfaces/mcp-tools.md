---
type: Interface
title: MCP tools
description: The six tools `singularrag mcp` serves over stdio, with their arguments and answers, and the hook and init that lead an agent to them.
status: draft
resource: crates/singularrag/src/mcp/server.rs
tags: [cli]
sources:
  - resource: crates/singularrag/tests/mcp.rs
    title: Pins the tool list, the descriptions and the instructions
  - resource: crates/singularrag/src/actor.rs
    title: The thread that owns the engine
  - resource: crates/singularrag-core/src/engine.rs
    title: What each call does
  - resource: crates/singularrag/src/hook.rs
    title: The query-first gate
  - resource: crates/singularrag/src/init.rs
    title: Installs the hook and the MCP entry
  - resource: crates/singularrag/src/main.rs
    title: The subcommands, the refresh budget and what the hook prints
  - resource: crates/singularrag/src/mcp/mod.rs
    title: The stdio transport
  - resource: crates/singularrag-core/src/find.rs
    title: What find_symbol answers
  - resource: crates/singularrag-core/src/trace.rs
    title: What trace_path answers
  - resource: crates/singularrag-core/src/changed.rs
    title: What changed answers
---
`singularrag mcp` serves the index of one workspace to a coding agent over stdio with six tools: `repo_map`, `find_symbol`, `trace_path`, `changed`, `entities` and `annotate`. Each successful answer is one block of plain text whose first line states how fresh the index is.

The tools, the hook and `init` are frozen: they keep working and keep their tests, and take bug fixes but no features.

## Contract

Every call that reaches the engine refreshes the index first, with a budget of 2 seconds for indexing; while another process holds the index lock it gives up after 500 ms and answers from what is there. An error from the engine, or a malformed `path::name`, is a tool result marked as an error, with only the message as its text, and the server stays up. A failed engine open is kept: every later call returns the same error until the server restarts. stdout carries only the protocol and logs go to stderr. The server exits with code 2 if the engine thread dies.

The first line is `# singularrag · index … · HEAD … · fresh`, with the segments described in [Map](../components/map.md). A successful answer from every tool but `annotate` ends that line with `retrieval r_NNNNNN` and records a [retrieval](../terms/retrieval.md) under the session key `mcp:<client>:<pid>:<start_ms>`, where `<client>` is the client's name from `initialize`, lower-cased and split at whitespace and colons, with the pieces joined by `-` (`unknown` if empty).

### `repo_map`

All arguments are optional: `query` (a question or identifiers), `focus_files` (workspace-relative paths that seed the ranking), `budget_tokens` (default 1024, clamped to 64..8192), `entities` (entity names) and `themes` (short phrases). It returns the [map](../components/map.md): files with the files that reference them, rows of line number and signature, notes and a count footer. Test and benchmark files count as referrers and are not served. The budget is soft: when anything ranks, at least one symbol is served even if it exceeds the budget.

### `find_symbol`

`name` is required. It matches a name exactly, by prefix, or by all the parts of a split identifier (`createSession` is `create` and `session`), not by any substring. The full-text index stems words (`porter unicode61`), so stemmed forms match too, and the prefix match applies to any word of a name. `kind` (an exact symbol kind, such as `function`, `section` or `table`) and `limit` (default 10, clamped to 1..50) are optional. Each hit is `path:line  kind  signature`, then the number of other referencing files with up to five of them and their counts and any references within its own file, then the notes on the symbol and the file. No match reads `no symbols matched`.

### `trace_path`

`from` and `to` are required, each `path::name`. It returns one line per hop of the shortest chain of references between the two files, walked in either direction, and `# N hops`. Two symbols in one file are 0 hops. `# no path within 6 hops` is the answer when the chain is longer than that, when the two files are not connected at all, and when one of two different files is excluded. A symbol that is not in the index is an error.

### `changed`

`base` is an optional git ref; a blank value counts as omitted. Without it the working tree is compared with `HEAD`, staged edits included, and with it the working tree is compared with that ref. Untracked files count in both cases. Each of at most 50 changed symbols reads `path::name (lines a-b)`, followed by `← ` and the referencing files when there are any; a changed indexed file in which no symbol was touched is listed as `(no symbol touched)`. Deleted files and excluded files are left out. Only roots that hold a `.git` entry take part, and a workspace with none answers `not a git checkout`. A root where `base` does not resolve is skipped; the call fails only if it resolves in none.

### `entities`

`query` is required (a name or a question); `entities` (whole names, compared after normalisation) and `limit` (default 10, clamped to 1..25) are optional. Each matched entity prints its name, type and description, the sections that state it, its relations (at most 30 in one answer), and for a process its steps with role, systems, section and implementing code. Up to 5 further processes, in which a matched entity is a step's role or system, are added on top of `limit` and marked `via step`. The footer counts entities, relations, steps when there are any, and sections. Descriptions are model output. The call embeds the query once when the index holds vectors, and never extracts. It answers only from what has already been extracted, so it is empty before the first extraction; `entities: N pending` in the header says that sections are still waiting.

### `annotate`

`path` and `text` are required and `symbol` is optional. It writes the agent's note on the file or symbol to [`map.toml`](../schemas/map-toml.md), replacing an earlier one on the same target; empty `text` removes it. The path must be an indexed file, the symbol defined in it, and the text at most 300 characters and free of anything that looks like a secret. It records no retrieval and answers with the freshness line and one sentence, such as `noted src/a.ts::f (1 note on this file)`.

### Descriptions and instructions

Each tool description is spelled three times: a constant in `server.rs`, the literal in its `#[tool]` attribute (the macro accepts no constant) and a copy in `tests/mcp.rs`. Unit and integration tests fail when they differ. The server's `INSTRUCTIONS` text names all six tools; the integration test pins its first sentence, its words about `entities` and `annotate`, and its ending. The CLI's `query`, `find`, `path`, `changed` and `entities` commands call the same engine methods; see the [CLI reference](cli.md).

### One engine thread

One OS thread owns the engine, opens it at the first call and takes calls one at a time. When a response reports stale files and the lock was free, the thread refreshes the rest in chunks while no call waits. While sections wait for extraction it runs a knowledge tick: the first 30 seconds after they start waiting, or as soon as a background refresh ends, then at once while progress is made and otherwise every 30 seconds. A tick checks for a waiting call before it embeds and before each section's extraction and step prompts, not inside them: a call can wait for the rest of the step in progress, which may be several model requests in sequence, each capped at 120 seconds. Since the engine opens lazily, no background work starts before the first call.

### Hook and `init`

`singularrag hook read` runs as a Claude Code `PreToolUse` hook on `Read`. It refuses at most one read per session: the first read of an indexed file before any `repo_map` call. `singularrag hook map` runs before `repo_map` and marks the session as mapped. For every other `Read`, every error included, and for every `repo_map`, the hook prints nothing, which leaves the permission decision with the host. Both exit 0 and keep their markers in the system temporary directory.

`singularrag init` installs for `--host claude`, `codex`, `copilot` or `all` (the default). For Claude it merges the two hooks into `.claude/settings.local.json`, or `.claude/settings.json` with `--project`, and a `singularrag` server into `.mcp.json`, keeping what is there. For Codex and Copilot it only prints the configuration and a line for `AGENTS.md`. Neither the hook commands nor the server entry pass `--repo`: the server serves its working directory, and the read hook takes the `cwd` field of the hook input; see [workspace.toml](../schemas/workspace-toml.md).

## Example

`repo_map` with `{"query": "session", "budget_tokens": 120}` on a small TypeScript repository:

```
# singularrag · index d221ee · HEAD f4f46bd · fresh · retrieval r_000001
src/auth/session.ts:  ← src/http/middleware.ts, src/cli/login.ts
    1  export interface Session
    2  export interface User
    3  export function createSession(user: User, ttl: number): Session
    7  export class SessionStore
src/http/middleware.ts:
    2  export function requireSession(token: string): Session
    5  export function attachSession(token: string): Session
src/util/log.ts:  ← src/cli/login.ts
    1  export function log(msg: string): void
# 7 of 11 symbols shown · 4 more ranked below budget · 4 recorded · widen with a larger budget or a focus file
```

## Related

- [Map](../components/map.md): the text `repo_map` returns
- [Retrieval](../terms/retrieval.md): what a call records
- [HTTP API](http-api.md): the same index for the person
- [CLI](cli.md): the commands `mcp`, `hook` and `init`
- [map.toml](../schemas/map-toml.md): where `annotate` writes
- [workspace.toml](../schemas/workspace-toml.md): which folders are served
- [Knowledge layer](../components/knowledge-layer.md): what `entities` reads
- [Journeys](../components/journeys.md): process steps
- [Budget](../terms/budget.md): the limit of `repo_map`
- [The person is the user](../decisions/the-person-is-the-user.md): why the tools are frozen
