---
type: Schema
title: workspace.toml
description: The optional file that names the folders one workspace indexes together and the local models it uses.
status: draft
resource: crates/singularrag-core/src/workspace.rs
tags: [ollama]
sources:
  - resource: crates/singularrag-core/src/models.rs
    title: The model defaults and the environment override
  - resource: crates/singularrag-core/src/walk.rs
    title: The walk of each root
---
A workspace is a directory that holds `.singularrag/`. Its optional `.singularrag/workspace.toml` declares the folders to index into one map, and which Ollama server and models the knowledge layer uses.

Without the file, or without any `[[root]]` in it, the directory is its own only root and every path is relative to it.

## Shape

```toml
[[root]]
name = "app"
path = "../app"                 # relative to the workspace directory, or absolute

[[root]]
name = "notes"
path = "/home/me/notes"

[models]
ollama = "http://127.0.0.1:11434"
embed = "nomic-embed-text"
extract = "qwen2.5:7b-instruct"
```

Each `[[root]]` needs both keys:

- `name`: 1 to 64 characters of `[A-Za-z0-9_-]`.
- `path`: a directory that exists. It is resolved to its canonical form.

`[models]` and each of its keys are optional, and the values above are the defaults. `SINGULARRAG_OLLAMA_URL`, when set and not empty, overrides `ollama`, with or without a file. An empty `ollama` string turns the models off.

Opening the workspace fails, naming the file, when:

- the file is not valid TOML or a root lacks `name` or `path`;
- a name is malformed or used twice;
- a path does not exist or is not a directory;
- one root lies inside another, two names for the same directory included;
- `models.api` is set to anything. Extraction runs through Ollama only.

Keys the parser does not know are ignored.

## Written by / Read by

A person writes it; singularrag only reads it. It is read when the workspace is opened: by every command that builds an engine, by `serve`, by the `mcp` server at its first tool call, and by the read hook. A process that has opened the workspace keeps that reading, so a change needs a restart.

The [indexer](../components/indexer.md) walks each root with that root's ignore files and the deny patterns of [`map.toml`](map-toml.md). The [knowledge layer](../components/knowledge-layer.md) takes its model settings from here, and `singularrag doctor` checks them.

## Invariants

- With declared roots every path is `<name>/<relative>`: in the index, in the map, in `map.toml`, in tool arguments and in the page. The paths in `map.toml` must start with a declared name.
- With declared roots the workspace directory is not indexed unless a root names it.
- No file belongs to two roots, because no root contains another.
- Renaming a root changes every path under it, so the next refresh removes the old files and indexes them anew. Answers in the extraction cache are keyed by content and are reused.
- `git_head` is kept per root, and the header line of a named workspace lists each root's commit or `none`.
- `changed` compares only roots that hold a `.git` entry.
- The workspace is the `--repo` directory, by default the current one; the read hook defaults to the `cwd` in its input instead. No parent directory is searched.

## Related

- [Indexer](../components/indexer.md): walks the roots
- [Knowledge layer](../components/knowledge-layer.md): uses the models
- [map.toml](map-toml.md): paths carry the root names
- [CLI](../interfaces/cli.md): `--repo` and `doctor`
- [Index tables](index-tables.md): where the prefixed paths are stored
