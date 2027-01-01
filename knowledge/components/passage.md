---
type: Component
title: Passage
description: Reads the text of one section or symbol from disk, exactly as written, after checking that the file is the one that was indexed.
status: draft
resource: crates/singularrag-core/src/passage.rs
sources:
  - resource: crates/singularrag-core/src/doc.rs
    title: The own ranges of a section
  - resource: crates/singularrag/src/serve/routes.rs
    title: The route that serves a passage
  - resource: ui/src/components/PassageText.tsx
    title: The Text region that shows it
  - resource: docs/plans/2027-01-01-rendering-phase-1-design.md
    title: Design, decisions and the gate
  - resource: eval/README.md
    title: The recorded check on the pinned corpora
---
A passage is the text a person reads when they select a section or a symbol in the UI. It is read from the file at the moment it is asked for. Nothing about it is stored in the index.

The [map](map.md) prints a heading or a signature for each symbol. The passage is the one place where text from a file's body reaches a reader, and only through `serve`. The [MCP tools](../interfaces/mcp-tools.md) do not return it.

## Responsibility

Return the exact source text of one symbol, or the reason it is not shown.

## Interface

- `locate(store, path, name, line)`: the indexed symbol with that name starting on that line, with the hash the indexer recorded for its file. A symbol is addressed by path, name and first line, never by id, because ids are reused.
- `render(workspace, located)`: reads the file and returns a `Passage` or an `Unavailable`. It touches no store, so the caller can release the store first.
- `read(store, workspace, path, name, line)`: `locate`, then `render`.
- `check_all(store, workspace)`: reads every indexed symbol and reports what it found. It is the gate check of rendering phase 1.
- `Passage`: `path`, `name`, `kind`, `parts` in file order, `tokens`, `truncated` and `total_lines`.
- `Part`: a `Span` (`line_start`, `line_end`, `byte_start`, `text`) or a `Gap` (`name`, `line`), the place of a subsection.
- `Unavailable`: `Changed`, `NotIndexed` or `Withheld`.
- `MAX_LINES` (400) and `MAX_BYTES` (64 KiB): a longer passage is cut at a line end, or inside a single line that alone exceeds the byte limit.

`GET /api/passage` in the [HTTP API](../interfaces/http-api.md) is the only caller outside tests.

## Depends on

- [Extraction](extraction.md): `doc::extract` reports, for each section of a Markdown, HTML or text file, the byte ranges it owns and where its subsections start.
- The [index tables](../schemas/index-tables.md): `files.content_hash` and the `symbols` rows.
- The workspace, to turn an indexed path into a file under its root.
- `approx_tokens` for the token count.

## Invariants

- No text is returned from a file whose bytes hash differently from `files.content_hash`. The secret check ran on the indexed content only, so changed content is not shown until it is indexed again. A file that is gone answers `Changed` too.
- A path that resolves outside its root answers `NotIndexed`, even when the bytes are the same. This covers a symlink swapped in after indexing.
- A skipped file has no content hash and answers `NotIndexed`.
- Every `Span` is an exact slice of the file: `text` equals the bytes from `byte_start`. Leading blank lines and trailing whitespace of a range are left out; nothing inside it is changed.
- A section owns its heading, its own text and its fenced code. It does not own a subsection that has a symbol of its own.
- Markdown front matter belongs to no one and is never shown: a `---` or `+++` block that opens the file, after an optional byte-order mark, closed by the same fence or by `...`. A block after a blank first line, and a block in a plain text file, are ordinary text.
- A `Gap` names a direct subsection only. A subsection of a subsection is marked in its own parent. The Markdown parser keeps a setext heading that follows other content inside the section before it, so its gap can appear there. Gaps after a cut are not listed.
- `key` symbols, inferred `type` and `field` symbols, and the `document` symbol of a JSON, JSON Lines, YAML or TOML file answer `Withheld`. Their lines are config values or sample data.
- A file excluded in `map.toml` is still readable. Exclusion governs retrieval, not reading.
- Code symbols, CSS rules, tables and columns are read by their line range. Sections, documents and HTML elements are read by own ranges.
- An HTML section owns its heading element only, the span the index records. The text under the heading is reached through the document symbol, which is the whole file.
- The extractor's section bodies are unchanged by the own ranges. The caches are keyed by body hash, and a test pins the bodies by digest.
- Reading a passage records nothing and refreshes nothing.

## Related

- [Extraction](extraction.md)
- [Map](map.md)
- [HTTP API](../interfaces/http-api.md)
