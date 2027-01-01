# Rendering phase 1 (read the passage) implementation plan

**Goal:** selecting a section or symbol in the UI shows its text exactly as on disk.

**Architecture:** the document extractor reports each tag's own byte ranges beside its body; a new core module `passage.rs` checks the file's hash against the index and slices the source; `serve` exposes it at `GET /api/passage`; `DetailPanel` gains a "Text" region.

**Tech stack:** Rust (core, serve), React and React Aria (ui), Bun tests, axe.

**Spec:** `docs/plans/2027-01-01-rendering-phase-1-design.md`. Parent: `docs/plans/2027-01-01-rendering.md`.

Executed natively in one session; the owner was away and said to continue. Each task is test first, then code, then a commit.

## Global constraints

- MCP tools, the hook, `init`, ranking and the index schema do not change. `repo_map` output stays byte-identical.
- `DocExtract.bodies` stays byte-identical; a test pins it.
- No text is returned from a file whose hash differs from `files.content_hash`.
- `key`, `type`, `field` symbols and the `document` symbol of JSON, JSON Lines, YAML and TOML files are withheld.
- Corpus text reaches the page as text nodes only.
- Knowledge pages stay `draft`; no `verified` entry.
- Rust checks run with the newest installed toolchain (1.101), which CI uses.

## Review focus

- A file replaced by a symlink to a path outside the workspace after indexing: no text.
- Two symbols with the same name in one file (two `## Notes` headings): the line picks the right one.
- A section whose own text is empty (a heading followed at once by a subsection): the heading line and a gap, no panic.
- A file with a byte-order mark or CRLF: spans are still exact slices and lines are right.
- A selection that changes while a request is in flight: the older answer is never shown.

## Tasks

### Task 1: own ranges in the extractor

- Modify `crates/singularrag-core/src/doc.rs`: `DocExtract.owns: Vec<Own>` with `Own { tag: usize, ranges: Vec<(usize, usize)>, children: Vec<usize> }`; filled for Markdown (document preamble, ATX and setext sections), HTML (each tag's element span) and plain text (the whole file).
- Tests first: bodies of every fixture document equal a snapshot taken before the change; own ranges for nested, setext, fenced, front-matter, CRLF and multi-byte inputs; ranges of a section and its children tile the section.

### Task 2: `passage.rs`

- Create `crates/singularrag-core/src/passage.rs`: `Span`, `Gap`, `Part`, `Passage`, `Unavailable`, `read(store, workspace, path, name, line)`, `MAX_LINES = 400`, and `check_all(store, workspace) -> CheckReport`.
- Tests first: every case in spec §4 "Core", and the review-focus cases that belong to the core.

### Task 3: the route

- Modify `crates/singularrag/src/serve/`: `GET /api/passage`, DTOs, and the file read kept off the store lock where possible.
- Tests first (`crates/singularrag/tests/serve.rs`): text, each `unavailable` value, the token check, a missing parameter.

### Task 4: the UI

- Modify `ui/src/api/`, `ui/src/components/DetailPanel.tsx` (or a new `PassageText.tsx`), and where the panel is mounted.
- Tests first: each state and sentence, the gap button, a stale answer dropped, line numbers hidden from assistive technology and unselectable, axe on each state.
- Check in the running app on a scratch fixture.

### Task 5: the check, the gate, the record

- `check_all` on the fixtures in a CLI or core test; on scratch copies of the four pinned corpora through an ignored test that takes the corpus path from the environment. Record the counts in the eval README.
- Every existing walk file and tier one on scratch copies, old binary against new. Record the docs set's value as 0.694.
- Bundle: a draft component page for the passage module, the serve and UI pages updated, a log line. Spec amended where the build departed from it.
- The full local check with Rust 1.101.

Then one whole-branch review by a fresh reviewer, one fix pass, and stop: report the numbers, push nothing, start nothing of phase 2.
