---
type: Interface
title: CLI
description: Every singularrag subcommand with its flags, as the binary prints them
status: stable
generated: { by: process:okf-gen-cli, at: 2026-12-27T02:10:45Z }
resource: crates/singularrag/src/main.rs
tags: [cli]
---

The command-line surface of singularrag. This file is generated from `singularrag --help` and each subcommand's `--help` by `bun knowledge/gen-cli.ts`; do not edit it by hand. Every command takes `--repo <dir>` (default: the current directory).

## Contract

```
Repo map with retrieval provenance for coding agents

Usage: singularrag [OPTIONS] <COMMAND>

Commands:
  index     Build or refresh .singularrag/index.db
  query     Print a token-budgeted repo map (what the repo_map tool returns)
  find      Look up symbols by name (what the find_symbol tool returns)
  eval      Tier-one eval: recall of gold symbols inside the budgeted map
  walk      Walk the UI's own data paths for a file of questions a person would bring (spec walks §3)
  path      The shortest chain of references between two symbols (what the trace_path tool returns)
  changed   The symbols a diff touches and who references them (what the changed tool returns)
  entities  What the corpus says about an entity and how it connects (what the entities tool returns)
  mcp       Serve the repo_map, find_symbol, trace_path, changed, annotate and entities tools to an agent over stdio (MCP)
  serve     Open the map UI on localhost
  hook      Claude Code PreToolUse hook (installed by `init`): reads the hook JSON on stdin
  doctor    Check Ollama, the configured models and the knowledge queue
  init      Install the query-first hook and the MCP entry for this repo
  help      Print this message or the help of the given subcommand(s)

Options:
      --repo <PATH>  Repo root. Defaults to the current directory
  -h, --help         Print help
  -V, --version      Print version
```

### `singularrag index`

Build or refresh .singularrag/index.db

```
Build or refresh .singularrag/index.db

Usage: singularrag index [OPTIONS]

Options:
      --repo <PATH>  Repo root. Defaults to the current directory
  -h, --help         Print help
```

### `singularrag query`

Print a token-budgeted repo map (what the repo\_map tool returns)

```
Print a token-budgeted repo map (what the repo_map tool returns)

Usage: singularrag query [OPTIONS] [TEXT]

Arguments:
  [TEXT]  Identifiers or a natural-language question

Options:
      --budget <BUDGET>  [default: 1024]
      --repo <PATH>      Repo root. Defaults to the current directory
      --focus <PATH>     Repo-relative files to seed the ranking; repeatable
      --entity <NAME>    Entity names that matter; repeatable
      --theme <TEXT>     Themes as short phrases; repeatable
  -h, --help             Print help
```

### `singularrag find`

Look up symbols by name (what the find\_symbol tool returns)

```
Look up symbols by name (what the find_symbol tool returns)

Usage: singularrag find [OPTIONS] <NAME>

Arguments:
  <NAME>

Options:
      --kind <KIND>
      --repo <PATH>    Repo root. Defaults to the current directory
      --limit <LIMIT>  [default: 10]
  -h, --help           Print help
```

### `singularrag eval`

Tier-one eval: recall of gold symbols inside the budgeted map

```
Tier-one eval: recall of gold symbols inside the budgeted map

Usage: singularrag eval [OPTIONS]

Options:
      --questions <QUESTIONS>  [default: eval/questions.toml]
      --repo <PATH>            Repo root. Defaults to the current directory
      --budget <BUDGET>        [default: 1024]
      --json
      --no-models              Run without the knowledge layer's models: no query embeddings, no semantic seeds
      --extraction <PATH>      A checked-in extraction (`{ "<path>::<heading>": … }`) to load before the questions, so the `entities` run can cite without a model
  -h, --help                   Print help
```

### `singularrag walk`

Walk the UI's own data paths for a file of questions a person would bring (spec walks §3)

```
Walk the UI's own data paths for a file of questions a person would bring (spec walks §3)

Usage: singularrag walk [OPTIONS] --questions <QUESTIONS>

Options:
      --questions <QUESTIONS>
      --repo <PATH>            Repo root. Defaults to the current directory
      --budget <BUDGET>        Token budget for locate walks [default: the walk file's `budget`, else 1024]. A walk's own `budget` still wins over this flag
      --json
      --no-models              Run without the knowledge layer's models: no query embeddings, no semantic seeds
      --extraction <PATH>      A checked-in extraction to load before the walks, so they run without a model
  -h, --help                   Print help
```

### `singularrag path`

The shortest chain of references between two symbols (what the trace\_path tool returns)

```
The shortest chain of references between two symbols (what the trace_path tool returns)

Usage: singularrag path [OPTIONS] <FROM> <TO>

Arguments:
  <FROM>  `path::symbol`
  <TO>    `path::symbol`

Options:
      --repo <PATH>  Repo root. Defaults to the current directory
  -h, --help         Print help
```

### `singularrag changed`

The symbols a diff touches and who references them (what the changed tool returns)

```
The symbols a diff touches and who references them (what the changed tool returns)

Usage: singularrag changed [OPTIONS]

Options:
      --base <BASE>  A git ref; default is the working tree against HEAD
      --repo <PATH>  Repo root. Defaults to the current directory
  -h, --help         Print help
```

### `singularrag entities`

What the corpus says about an entity and how it connects (what the entities tool returns)

```
What the corpus says about an entity and how it connects (what the entities tool returns)

Usage: singularrag entities [OPTIONS] <QUERY>

Arguments:
  <QUERY>  A name or a question

Options:
      --entity <NAME>  Entity names you already know; repeatable
      --repo <PATH>    Repo root. Defaults to the current directory
      --limit <LIMIT>  [default: 10]
  -h, --help           Print help
```

### `singularrag mcp`

Serve the repo\_map, find\_symbol, trace\_path, changed, annotate and entities tools to an agent over stdio (MCP)

```
Serve the repo_map, find_symbol, trace_path, changed, annotate and entities tools to an agent over stdio (MCP)

Usage: singularrag mcp [OPTIONS]

Options:
      --repo <PATH>  Repo root. Defaults to the current directory
  -h, --help         Print help
```

### `singularrag serve`

Open the map UI on localhost

```
Open the map UI on localhost

Usage: singularrag serve [OPTIONS]

Options:
      --port <PORT>  [default: 0]
      --repo <PATH>  Repo root. Defaults to the current directory
      --no-open
  -h, --help         Print help
```

### `singularrag hook`

Claude Code PreToolUse hook (installed by \`init\`): reads the hook JSON on stdin

```
Claude Code PreToolUse hook (installed by `init`): reads the hook JSON on stdin

Usage: singularrag hook [OPTIONS] <EVENT>

Arguments:
  <EVENT>
          Possible values:
          - read: PreToolUse on Read
          - map:  PreToolUse on mcp__singularrag__repo_map

Options:
      --repo <PATH>
          Repo root. Defaults to the current directory

  -h, --help
          Print help (see a summary with '-h')
```

### `singularrag doctor`

Check Ollama, the configured models and the knowledge queue

```
Check Ollama, the configured models and the knowledge queue

Usage: singularrag doctor [OPTIONS]

Options:
      --repo <PATH>  Repo root. Defaults to the current directory
  -h, --help         Print help
```

### `singularrag init`

Install the query-first hook and the MCP entry for this repo

```
Install the query-first hook and the MCP entry for this repo

Usage: singularrag init [OPTIONS]

Options:
      --project      Write .claude/settings.json (shared) instead of .claude/settings.local.json
      --repo <PATH>  Repo root. Defaults to the current directory
      --host <HOST>  [default: all] [possible values: claude, codex, copilot, all]
  -h, --help         Print help
```

## Example

```sh
singularrag --repo . index
singularrag --repo . doctor
```

## Related

- [MCP tools](mcp-tools.md)
- [HTTP API](http-api.md)
- [Indexer](../components/indexer.md)
