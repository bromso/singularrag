# singularrag

singularrag is a local, model-optional tool for a person understanding a corpus. It indexes code, text documents and database schemas (Prisma, SQL DDL) from one or several folders into a single SQLite map, infers types and fields for JSON and JSON Lines files that hold records, extracts people, systems, concepts, processes and their steps with a local Ollama model, and shows the result as a ranked map, a knowledge graph, Journeys and a retrieval panel where every item carries its provenance. The same index is served to coding agents over MCP; that side is frozen. The person is the user.

Status: v0; the person-facing UI, the agent tools and the walks that judge it are in place.

## Install

```sh
cargo install --path crates/singularrag
```

The UI is embedded in the binary at compile time, so build it first or the install fails: `cd ui && bun install && bun run build`.

Requires a Rust toolchain (1.85+) and Bun. The binary is self-contained; the index lives in `.singularrag/index.db` inside each repo (add it to `.gitignore`; `map.toml` next to it is meant to be committed).

## Connect an agent

The server reads the repo from its working directory, or `--repo PATH`.

If your host shows up as `unknown` in the retrieval rail, tell us what `clientInfo.name` it sends.

### Claude Code

```sh
claude mcp add --transport stdio singularrag -- singularrag mcp
```

Or project-scoped, in `.mcp.json` at the repo root:

```json
{
  "mcpServers": {
    "singularrag": {
      "command": "singularrag",
      "args": ["mcp"]
    }
  }
}
```

### Codex CLI

In `~/.codex/config.toml`:

```toml
[mcp_servers.singularrag]
command = "singularrag"
args = ["mcp"]
# cwd = "/path/to/repo"   # optional; defaults to Codex's working directory
```

### Copilot CLI

In `~/.copilot/mcp-config.json` (or `.copilot/mcp-config.json` in the repo):

```json5
{
  "mcpServers": {
    "singularrag": { "type": "stdio", "command": "singularrag", "args": ["mcp"] }
  }
}
```

## See what the agent was given

```sh
singularrag serve
```

Opens `http://127.0.0.1:<port>/#token=…` in your browser. The page shows every retrieval an agent made (grouped by host), the repo as a keyboard-navigable treegrid with each symbol marked served, cut or untouched for the selected retrieval, and the reasons in plain sentences. Pin or exclude files and symbols and leave notes; they are written to `.singularrag/map.toml` (commit it) and apply to the agent's next retrieval. The index refreshes as files change; the badge says how fresh it is.

Switch the main pane to **Map** for a Sigma.js projection of the same data: every indexed file is a node and every reference an edge, laid out once per index version; the selected retrieval paints files as served (filled), cut (ringed) or untouched (dimmed), a symbol's blast radius can be shown from the detail panel, and boundaries — named groups of files kept in `map.toml` — are drawn as labelled regions and edited from the panel. The treegrid stays the canonical view: the map has a summary label and a "Switch to table" control, and everything the map shows is also in the panel.

To find something by name, type in **Find a process** in the Journeys view (it pages through every process, 50 at a time, alongside the role filter) or in **Find an entity** in the empty detail panel, which searches every entity, including those past the map's top 500, and opens it with all its mentions, relations and, for a process, its steps.

The server binds to localhost only and requires the per-run token in the URL. `--port N` pins a port, `--no-open` skips the browser.

Building from source needs Bun for the UI: `cd ui && bun install && bun run build`, then `cargo build --release`.

## Local models

The knowledge graph, Journeys and the `entities` tool need a local [Ollama](https://ollama.com) with two models, one that extracts and one that embeds; everything else works without them.

```sh
ollama pull qwen2.5:7b-instruct
ollama pull nomic-embed-text
```

Run `singularrag doctor` in the repo to check that Ollama answers, both models are pulled and how many sections wait for extraction. To use other models, or to index several folders as one workspace, see [`knowledge/schemas/workspace-toml.md`](knowledge/schemas/workspace-toml.md). Every command and flag, `init` included, is in [`knowledge/interfaces/cli.md`](knowledge/interfaces/cli.md).

## Where the knowledge is

The same pages are published at <https://bromso.github.io/singularrag/>, with a landing page and a Get started guide. How singularrag is built, what it stores, what it serves and why it is the way it is are described in the knowledge bundle at [`knowledge/index.md`](knowledge/index.md): components, schemas, interfaces, runbooks, decisions and terms. The first wave is `draft`, reviewed against the code but not yet verified by a person; `stable` means a person has checked the concept against the code it describes, and the CLI reference is generated from the binary. The measured results of every eval and walk run stay in [`eval/README.md`](eval/README.md). Dated design specs and plans under `docs/` are history.
