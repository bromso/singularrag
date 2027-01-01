# Rendering plan for singularrag

Ideas taken from TLDR-G, redesigned for this codebase in Rust.

Written against `bromso/singularrag` at `48f2b96` and `niclasj79/tldr-g` at `8e1e19a` (2027-01-01). Save this as `docs/plans/2027-01-01-rendering.md`.

## How to use this file (Claude Code: read this first)

This is a scoped proposal, not an approved design. Work on one phase at a time.

1. Read `AGENTS.md`, `knowledge/index.md` and all of `knowledge/decisions/`. Check every claim about the code below against the code. If this file is wrong, say so before designing around it.
2. For the current phase, run the brainstorming skill. Question the problem and the scope before the solution, and ask Jonas **one question at a time**. Each phase lists its open questions.
3. Write the design to `docs/plans/<date>-<phase>-design.md`, get it approved, then run the writing-plans skill.
4. Stop at each phase's gate and report the numbers. Do not start the next phase without a yes.

Start with Phase 1. Phases 1 to 3 build on each other, 4 and 5 are independent, and 6 is optional.

## The problem

singularrag ranks well, respects a budget and explains its reasons. But it has one level of detail: a heading or a signature.

- `map::render` prints `line  signature`. No route returns section text, and `DetailPanel.tsx` shows the path, reasons, knowledge and notes, never the text itself.
- "The person is the user" is the governing decision, yet that person must open an editor to read what was found.
- `eval/README.md` saw the same gap from the agent side: trace, blast and placement questions "want bodies, and a map of signatures does not remove that".

**Goal:** a person asks a question, reads the evidence in the UI at a depth that fits the budget, and can later check whether that evidence still holds.

## What TLDR-G contributes

The engine is a closed binary. The public repository (Apache-2.0) has contracts, a verifier, a provenance store and method templates, but no ranking or rendering code. Its `docs/llms-full.txt` says it publishes no benchmark figures, and the resolution demo is an authored storyboard. **So there is no evidence that variable resolution beats plain passages. Phase 2 has to produce it.**

| Idea | Source | singularrag today | Decision |
|---|---|---|---|
| Detail per item: pointer, sentence, passage | Slide, `docs/visual-demo/resolution-study` | Label only | **Phases 1 and 2** |
| Hard token budget | README, `MCP-QUICKSTART.md` | Soft budget on labels | **Phase 2**, new view only |
| Say what was left out, and why | `render_plan.summary` in `MCP-QUICKSTART.md` | Cut items recorded, 25 at most | **Phase 2** |
| Record the exact evidence by hash | `render-trace-v2.schema.json` | Path, name and line, no text hash | **Phase 3** |
| Use decides what to bake next | Slide only ("render affinity") | Extraction queue is oldest first | **Phase 4** |
| Show which decision was superseded | `llms-full.txt`, resolution demo | Nothing | **Phase 5**, probe first |
| Signed receipt, verified offline | `attestation.py`, `verify.html` | Nothing | **Phase 6**, optional |
| Graph, provenance, MCP server, local models | README | Already there | Nothing to do |

## Rules for every phase

- **The MCP tools, the hook and `init` stay frozen.** `repo_map` output stays byte-identical. New work goes in new core functions and `serve` routes.
- **Ranking does not change.** `rank_symbols` stays free of model calls and deterministic.
- **The gate holds:** no walk that passed now fails, and tier one stays within 0.02. Each phase ships walks of its own on a fixture and on a real corpus. Never edit an existing id.
- **Section bodies stay byte-identical.** `DocExtract.bodies` feeds caches keyed by body hash, so changing one costs model calls. Pin this with a test.
- **At most one schema bump, in Phase 3.** A bump drops the knowledge rows and the retrieval history. Before a new binary opens a pinned corpus, copy its `.singularrag/`; the v8 bump wiped two of them.
- **Nothing leaves the machine**, and no new model calls.
- **Update `knowledge/`** as `knowledge/runbooks/maintain-the-bundle.md` says, with `draft` status.

## Phase 1: Read the passage

**Outcome:** selecting a section or symbol in the UI shows its text, exactly as it is on disk.

**Core:** new `crates/singularrag-core/src/passage.rs`.

```rust
pub struct Span { pub line_start: u32, pub line_end: u32, pub text: String }
pub struct Passage {
    pub path: String, pub name: String, pub kind: String,
    pub spans: Vec<Span>,       // exact source slices, in order
    pub tokens: usize,          // tokens::approx_tokens
    pub truncated: bool,
}
pub enum Unavailable { Changed, NotIndexed, Withheld }
```

- Do not read the text from `sections_fts`. `doc::blank` overwrites headings, fences and child sections with spaces, so the stored body is not the source.
- Read the file through `Workspace::abs_of`, hash it as the indexer does, and compare with `files.content_hash`. On a mismatch return `Changed`, never text from a file the secret check has not seen.
- Have `doc.rs` return a section's own source ranges beside its body. A section excludes child sections that have their own symbol.
- Include fenced code, because the reader needs it. Always exclude front matter.
- Return `Withheld` for `key` symbols: config values are never shown today, and that rule stays.
- For code, return the lines from `line_start` to `line_end`.

**Route:** `GET /api/passage?path=&name=&line=`. Do not address by symbol id, since ids are reused. Serve only paths that are indexed and not skipped. Use the same token and host checks as the other routes.

**UI:** a "Text" region in `DetailPanel` with line numbers.

- Render as text nodes, never as HTML. The corpus is untrusted input.
- Loading must not move focus. Text must reflow at 320 px and survive WCAG 1.4.12 text spacing.
- Write a plain sentence for each `Unavailable` case.

**Tests:** nested headings, setext headings, CRLF, multi-byte text (å, ä, ö), a file changed after indexing, a path outside the workspace, a symlink, and a named multi-root workspace.

**Gate:** every span is a byte-exact slice of its file for all sections in the pinned corpora. Bodies are unchanged, all walks hold, and the axe tests pass.

**Open questions**
1. Should an excluded file still be readable when the person selects it?
2. Is plain text enough, or is rendered Markdown needed? Recommendation: plain text first.

## Phase 2: Spend the budget on detail

**Outcome:** for one question, the top evidence reads in full, the next as excerpts and the rest as labels, all under a hard budget. Moving a slider shows the trade.

### Levels

| Level | Shows |
|---|---|
| Label | Path, line, heading or signature |
| Excerpt | Label plus one or two whole sentences, as exact slices |
| Passage | Label plus the section's own text, up to a cap |

Code symbols have only Label and Passage.

### The ladder

The storyboard's levels are hand-authored, so this algorithm is ours. Build one fixed list of upgrade steps from the ranking, without looking at the budget:

- Each item at rank `r` has up to three steps, with priority `r × weight[level]`.
- Sort by priority, then level, then rank. Each step costs only its added tokens.
- The view at budget `B` is **the longest prefix of that list that fits `B`**.

Two properties follow, if every step only adds text:

- **Monotone:** a larger budget never lowers any item's level, so the slider never makes text vanish.
- **Cheap to explore:** the server sends the steps with running totals once, and the slider picks a prefix in the client.

Cap a passage (start at 600 tokens, cut at a sentence end, `truncated: true`) so one long section cannot block the list. Start the weights at label 1, excerpt 4, passage 12. **These numbers are guesses; the probe sets them.**

Unlike `repo_map`, this budget is hard: count headers and labels, and never exceed it.

### Choosing the sentences

- Split into blocks first (paragraph, list item, table row), then sentences. Consider the `unicode-segmentation` crate, and test Swedish abbreviations such as "t.ex." and "bl.a.".
- Score each sentence by the query terms it contains. FTS5 `highlight()` on `sections_fts` should mark matches with the same Porter stemming as the index. Blanking keeps byte length, so offsets should map back to the source. Verify this first.
- With no term match, use the first sentence and mark the reason `opening`. This is a known weakness: a section found only by meaning has no matching words.

### Surface

- New core module `view.rs`, and `GET /api/retrievals/{id}/view`. `POST /api/query` is unchanged.
- The view states what was left out, in sentences built only from stored data, in the style of `reasonsToSentences`. Example: "31 more sections ranked below this budget."
- An "Evidence" view in rank order, with a labelled slider (React Aria is already a dependency), `aria-valuetext` such as "2,048 tokens: 4 passages, 9 excerpts, 22 labels", and debounced announcements.
- Use an ordered list. TLDR-G's bead map is attractive, but position and colour should not be the only way to read it.

### Probe before building the UI

Write this down and commit it before running anything.

- Add a walk kind `evidence`: it passes when a gold section is shown at Excerpt or Passage **and** the shown text contains `gold_text`. This amends the walks spec, which says gold is never text.
- Write at least 24 such walks on the handbook and `singularrag-pinned` corpora, before running any.
- Compare the ladder with **flat**: full passages in rank order until the budget is spent. Run both at 1024, 2048 and 4096.

| Result at 2048, seeds on | Action |
|---|---|
| Ladder passes at least 3 more walks than flat, and loses at most 1 that flat passes | Build the ladder |
| Anything else | Ship flat passages with the slider, delete the ladder, record why in `eval/README.md` |

Report at 4096 as well. Tune weights on half the walks only, and decide on the other half plus the total. If both fail the same walks, the limit is ranking, not rendering; record that and stop.

**Tests:** property tests for monotonicity, the hard budget and determinism; every shown text is an exact slice of its file.

**Open questions**
1. A retrieval records the served items plus 25. Is that enough for a view at 8192, or should the query run at the maximum budget?
2. Does the Evidence view replace the retrieval's tree marking, or sit beside it?

## Phase 3: Keep evidence and check it later

**Outcome:** a person saves an evidence view, returns in a month, and sees "7 unchanged, 1 moved, 1 changed, 0 gone".

**Schema v9:**

- `views`: `id`, `retrieval_id`, `query`, `budget`, `index_version`, `git_head`, `recipe_hash`, `rendered_sha256`, `created_at_ms`.
- `view_items`: `view_id`, `ord`, `path`, `name`, `kind`, `line_start`, `line_end`, `level`, `reason`, `file_hash`, `text_sha256`.
- `recipe_hash` covers the ranking constants, ladder weights, the relevant part of `map.toml` and the model names, so a changed result can be explained.
- Store hashes and locations, not source text.
- Convert CRLF to LF before hashing text, so a checkout's line endings do not read as a change.
- Keep these tables across future bumps under their own `history_version`, as the caches are. Consider the same for `retrievals`. Each row must make sense without a symbol id.

**The check** is deterministic and calls no model:

| Status | Meaning |
|---|---|
| Unchanged | Same text at the same place |
| Moved | Same text elsewhere in the same file, or under the same name |
| Changed | The section exists but its text differs |
| Gone | No section or file with that identity |

**Surface:** save and re-check in the Evidence view, and `singularrag view check <id>`. Status must not rely on colour alone.

**Gate:** a fixture walk per status, using patches as `change` walks do. Opening a v8 index keeps the caches and makes no extraction call. The view tables survive a simulated later bump.

**Open question:** save every view automatically, or only on request? Recommendation: on request, so the list stays meaningful.

## Phase 4: Extract first what people read

**Outcome:** on a large corpus, knowledge appears first where the person is working. The handbook's 983 sections took about three hours, oldest first.

- Change only the order in `knowledge::claim_rows`: sections served in the last 50 `serve` retrievals go first, then `queued_at_ms`. The function also sorts the claimed rows after the update, so change that sort too.
- Match by path and name, not symbol id. Ignore `walk`, `eval` and MCP sessions.
- Reserve at least two of the five rows per tick for the oldest, so nothing starves.

**Do not feed usage into ranking.** It would reward what was already shown, and the same question would stop giving the same order.

**Gate:** with the fake Ollama, sections from a recent query are extracted before older ones, and a full drain still empties the queue. Extraction order can influence an entity's stored type, so run walks only on fully drained indexes.

## Phase 5: Show what has been superseded

**Outcome:** evidence from a replaced decision says so and links to what replaced it.

**Probe first, no product code.** Count explicit markers in the handbook corpus, this repository and one real notes folder:

- Front matter: `status: deprecated` or `superseded`, `superseded_by`, `supersedes`, `replaces`.
- Text with a link or path on the same line: "Superseded by", "Replaced by", "Amended by", "Ersätts av", "Ersätter".

Continue only if two of the three corpora have at least 10 markers each that resolve to an indexed section, and at least 9 of 10 sampled are correct. Otherwise record the count and stop.

If it passes:

- Read explicit markers only. No model guesses, and no inference from file dates.
- Parse only the allow-listed front matter keys. The rest stays hidden.
- Show a label and a link in the Evidence view. Do not demote or hide the old section; the person decides.

## Phase 6 (optional): Signed receipts

Build this only when someone other than Jonas needs to verify evidence. Phase 3 already covers a single user.

- `singularrag view export <id> --sign` writes a `render_trace` version 2 payload in an Attestation Envelope version 1, so TLDR-G's `verify.html` and `tp-vrg-verify` can check it.
- Crates to evaluate: `ed25519-dalek`, `sha2`, `base64`.
- **Canonical JSON:** sorted keys, compact, UTF-8, integers only. Sort keys explicitly; a dependency can turn on `serde_json/preserve_order` for the whole build. Sign every envelope field except `payload` and `signature`.
- **Field mapping:** `surface: "query"`, `generation: "not-requested"`, `model_label: null`, `sufficiency.verdict: null`, `caller: null` with `caller_kind: "none"`. Labels become `pointers`; excerpts and passages become `citations`. Put `recipe_hash` in `recipe.topology_profile.resolved_hash`, and add a `producer` field naming singularrag.
- **Verify strictly:** reject small-order and non-canonical points, and a `signed_by` that names a different key. `attestation.py` explains both attacks.
- **Key storage:** the user's data directory with mode 0600, created atomically, never inside a repository.
- **Say what it means:** the evidence is unchanged since this key signed it. It does not prove who signed, when, or that the sources are right. The file contains the question and file paths, so warn before export.

**Gate:** TLDR-G's conformance kit accepts the output, both verifiers say valid, and changing one character makes both say invalid.

## Not adopting

- **Swarm Factory and Release Check.** The Superpowers workflow, CI and the walks gate cover this for one maintainer.
- **The 73-family relation ontology.** Relations here are free text, and typing them means a new prompt and a full re-extraction. Revisit if Phase 5 shows that explicit markers are too rare.
- **The "Company Factory" row on the slide.** The slide labels it a conceptual model and a proposed workflow.
- **Answer generation.** Showing evidence is the product.
- **Anything learned by taking the desktop binary apart.** Use the public contracts and our own measurements.

One habit is worth keeping: write the decision rule before the run, as Phases 2 and 5 do.

## Licensing

Everything here is a new implementation of ideas and a published format. If a phase copies TLDR-G fixtures, schemas or code, keep the Apache-2.0 licence text and attribution beside them. singularrag has no licence file or `license` field today; decide that before vendoring anything.

## Not yet tested

Found by reading, not by running. Check each before relying on it.

1. The ladder weights and passage cap give a useful mix at 1024 to 4096 tokens (Phase 2).
2. FTS5 `highlight()` returns offsets that map back to the source (Phase 2).
3. The Phase 6 field mapping passes TLDR-G's conformance kit and verifiers.

## Definition of done, each phase

- `cargo fmt --all --check`, `cargo clippy --all-targets -- -D warnings`, `cargo test --workspace --locked`.
- In `ui/`: `bun run typecheck`, `bun test`, `bun run build`.
- `bun test knowledge/` and `bun knowledge/lint.ts --check --with-binary target/debug/singularrag`.
- The walks run as in `knowledge/runbooks/run-the-walks.md`, with results in `eval/README.md`, including a result that says no.
