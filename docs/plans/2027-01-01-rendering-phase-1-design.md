# Rendering phase 1: read the passage

Date: 2027-01-01. Branch: `rendering-v0`, from `main` at `97a4c87`. Status: approved in conversation, section by section.

Parent: `docs/plans/2027-01-01-rendering.md`, phase 1 of 6. This design covers phase 1 only.

## Outcome

A person selects a section or a symbol in the UI and reads its text, exactly as it is on disk, with line numbers. Today the detail panel shows the path, the reasons, knowledge and notes, and never the text.

Success:

- Every span shown is a byte-exact slice of its file, for every section in the four pinned corpora.
- Stored section bodies are byte-identical to before.
- Every existing walk keeps its score, and tier one stays within 0.02 of its recorded values.
- The axe tests pass on every state of the new region.

## Corrections to the parent plan

The parent was written against `48f2b96`. Checked against `97a4c87`:

- **New symbol kinds.** Since #38, record files carry inferred `type` and `field` symbols. Their source lines are sample data, which that design keeps out of the index and the UI. They are withheld here, with `key` symbols.
- **Tier-one baseline.** The docs set reads 0.694 since #38. That is its recorded value from now on.
- **Blanking.** Stored bodies have fenced code, subsections and front matter blanked. The heading line was not confirmed to be blanked; the design does not depend on it.

## Decisions

| Question | Decision |
|---|---|
| Which symbols show text | Document sections and code show text; all data values are withheld |
| A file excluded in `map.toml` | Readable; exclude governs retrieval, not reading |
| Form of the text | Plain source text, nothing interpreted |
| A section with subsections | Its own text, with each subsection's place marked and linked |
| How own text is found | The indexer's extractor, run again on request |
| Tier-one baseline for the docs set | 0.694 |

## 1. The core module

A new `crates/singularrag-core/src/passage.rs` with one entry point: given a path, a symbol name and the symbol's first line, return the text or the reason it is not available.

```rust
pub struct Span { pub line_start: u32, pub line_end: u32, pub text: String }
pub struct Gap { pub name: String, pub line: u32 }          // a subsection's place
pub enum Part { Text(Span), Gap(Gap) }
pub struct Passage {
    pub path: String, pub name: String, pub kind: String,
    pub parts: Vec<Part>,        // in file order
    pub tokens: usize,           // tokens::approx_tokens over the text shown
    pub truncated: bool,
    pub total_lines: u32,
}
pub enum Unavailable { Changed, NotIndexed, Withheld }
```

**Checks, in this order:**

1. The path has a `files` row that is indexed and not skipped. Otherwise `NotIndexed`.
2. The file is read through `Workspace::abs_of`. A path that resolves outside every root is `NotIndexed`.
3. The bytes are hashed as the indexer hashes them and compared with `files.content_hash`. A mismatch is `Changed`, and no text is returned: the secret check has not seen the new content.
4. A symbol with that name and first line exists in the file. Otherwise `NotIndexed`.

**Which text:**

- **A Markdown or HTML section, and a document's preamble:** the section's own byte ranges. The document extractor gains one output beside `bodies`: for each `section`, `document` and `element` tag, the byte ranges that belong to it and to no subsection with a symbol of its own. Fenced code is inside these ranges. Front matter is not.
- **A code symbol, a CSS rule, a table, a column:** the lines from `line_start` to `line_end`.
- **Withheld:** a `key` symbol; an inferred `type` or `field`; the `document` symbol of a JSON, JSON Lines, YAML or TOML file.

**Gaps.** Where a subsection sits between two ranges of own text, or after the last one, the passage carries a gap with the subsection's name and first line.

**Size.** A passage longer than 400 lines is cut at a line end, `truncated` is set and `total_lines` gives the full count. 400 is a starting value.

**Untouched:** `DocExtract.bodies`, ranking, the index schema, the MCP tools, the hook and `init`.

**To confirm while building:** a second parse of a file whose hash matches yields the same sections, by name and line, as the rows the indexer stored.

## 2. The route

`GET /api/passage?path=…&name=…&line=…`, behind the same token and host checks as the other routes. Symbols are not addressed by id, because ids are reused.

| Case | Answer |
|---|---|
| Text found | `200`: `path`, `name`, `kind`, `parts`, `tokens`, `truncated`, `total_lines` |
| Not available | `200`: `unavailable` is `changed`, `not_indexed` or `withheld`; no text |
| A parameter is missing | `400`, as the blast route answers |

- The route reads the index as it stands and does not refresh first. A file edited since answers `changed` until the watcher's next refresh.
- Reading a passage records nothing: no retrieval, no history.
- The file is read outside the store lock where that is possible.

## 3. The UI

A "Text" region in `DetailPanel`, shown for a selected symbol, below the reasons and above the notes.

- **Structure:** a heading "Text", then one block per span. Line numbers sit in their own column, hidden from assistive technology and left out of copied text. A gap is one line, such as "Subsection: Kolbeinsey, line 42", and is a button that selects that subsection.
- **Rendering:** text nodes only, monospace, wrapping on. Corpus text is never interpreted as HTML or Markdown.
- **States, each a plain sentence:**

| State | Sentence |
|---|---|
| Loading | "Loading text…" (announced politely; focus does not move) |
| Changed | "This file changed since it was indexed. The text will show after the next refresh." |
| Withheld | "Values in data and config files are not shown." |
| Not indexed | "This symbol is not in the index." |
| Truncated | "Showing the first 400 of 1,240 lines." |
| Request failed | the panel's existing error style, with a Retry button |

- **Loading:** on selection, cancelling the previous request, so moving fast through the tree never shows another symbol's text. It reloads when the index version changes.
- **Accessibility:** the region is labelled by its heading. The text is a named, focusable, scrollable region. It reflows at 320 px without scrolling in two directions and holds under the WCAG 1.4.12 text-spacing overrides. No state relies on colour alone.

## 4. Tests, the check, the gate

**Tests, written first.**

- **Core:** nested headings; setext headings; a section with fenced code; front matter left out; CRLF; multi-byte text (å, ä, ö) sliced on exact bytes; an HTML file where two sections share a line; a code symbol; each withheld kind; a file changed after indexing; a skipped file; a path outside the workspace; a symlink that points outside it; a named multi-root workspace; the 400-line cut.
- **Bodies pinned:** a test compares `bodies` on every fixture with their output before this change.
- **Route:** each answer shape, the token check, a missing parameter.
- **UI:** each state; the gap button; a cancelled stale request; line numbers absent from copied text; axe on each state.

**No new walk kind.** The walk format has no way to say "the text is shown", and the parent plan adds the `evidence` kind in phase 2. Phase 1 ships a check of its own instead:

- For every symbol that should have text, each span is a byte-exact slice of its file.
- A section's spans and its subsections together cover the section, with no overlap.

A CLI test runs this check on the fixtures. It is run by hand on scratch copies of the four pinned corpora, and the counts are recorded in the eval README: symbols read, withheld, truncated, failures.

**The gate.**

- The check passes on the four pinned corpora with no failure.
- Every existing walk file keeps its score. Tier one stays within 0.02 of its recorded values; the docs set's recorded value is 0.694.
- The full local check passes with the newest installed Rust toolchain, the one CI uses.
- Work stops here. The numbers are reported before phase 2 starts.

**Bundle.** A new draft component page for the passage module; the pages for the serve routes and the detail panel updated; a line in `knowledge/log.md`. All `draft`.

## Non-goals

Budgets, excerpts and the ladder (phase 2). Saving or re-checking evidence (phase 3). Any schema change. Any change to MCP output, ranking or stored bodies. Rendered Markdown, syntax highlighting, search within the text, copy buttons. Text for a file row or for a skipped file.

## Open points

- Whether 400 lines is the right cut; to be judged after reading real sections.
- Whether the file read can always happen outside the store lock, given that the hash comes from the store.

## Amendments from the build (2027-01-01)

The owner approved the four sections in conversation and was away when this file and the plan were written, so neither was reviewed in writing before the build. What the build changed or settled:

- **`Span` carries `byte_start`.** The gate needs it to prove that a span is a slice of the file. The route does not serve it.
- **A file that is gone answers `Changed`.** Only a path that resolves outside its root answers `NotIndexed`.
- **A gap names a direct subsection only.** The Markdown parser keeps a setext heading that follows other content inside the section before it, so its gap appears there. The stored bodies already follow that shape.
- **An HTML section owns its heading element.** That is the span the index records for it.
- **A stale answer is dropped, not cancelled.** The UI's request helper takes no abort signal.
- **The Text region sits after the knowledge and member lists** and before the pin buttons: below the reasons and above the notes, as designed.
- **The check also covers whole files.** For every Markdown file, each byte outside front matter and whitespace belongs to exactly one section.
- **No detail-panel page exists in the bundle.** The new passage component page covers the region.

Open points, answered:

- **The file is read outside the store lock.** The route looks the symbol up under the lock, releases it, then reads and parses.
- **A second parse finds the indexed sections.** On the four pinned corpora every indexed symbol was found by name and line: none read as not indexed.
- **400 lines.** 20 symbols across the four corpora are longer and are cut. Whether 400 is right is still to be judged by reading.

Found and left as it is:

- **At 320 px the app shell scrolls sideways.** Its three columns have fixed minimum widths. The Text region wraps and does not scroll sideways inside its column, and holds under the text-spacing overrides. The shell's layout predates this phase.

## The final review (2027-01-01)

One independent reviewer read the whole branch. It found no way to read bytes the secret check had not seen, or bytes outside the roots. Fixed, each with a test that failed first:

- Sibling setext headings after the first were marked as a subsection nowhere.
- Front matter closed with `...`, or opened after a byte-order mark, was shown.
- The 400-line cut did not bound size. A passage is now also cut at 64 KiB, inside a line if one line alone is longer.
- A symbol with no text of its own showed an empty region. It now says so.

Not fixed, the owner's call:

- **An HTML section shows only its heading element.** Showing the text under it means defining where an HTML section ends, which the index does not do today.

Deferred, minor:

- The lookup ignores the symbol's kind, so an HTML element and a section with the same name and line share one answer.
- Subsections that start after a cut are not listed.
- If the second parse ever missed a Markdown section, its raw lines would be served. It should answer "not indexed"; no input was found that triggers it.
- "Loading text…" is a status mounted with its text, so a screen reader may skip it or repeat it on every selection.
- After the tree row loses focus, a file edit that moves the heading reloads with the old line and says the symbol is not in the index.
- A non-numeric `line` gets a plain-text 400, not the JSON error body.
- The file is read and parsed on the async worker.
- Tests: the bodies pin covers one synthetic document per format; the `changed` answer over HTTP accepts either outcome; copy without line numbers is asserted by class only.
