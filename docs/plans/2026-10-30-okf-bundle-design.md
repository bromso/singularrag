# singularrag knowledge bundle (OKF) design

**Status:** v0 design, approved in brainstorm 2026-10-30.
**Scope:** the bundle, its conventions, its lint and CI, and the first wave of concepts. The Fumadocs site that will render it is phase 2 and is out of scope; §8 is its handoff contract.

## Context

singularrag is a local, model-optional tool for a person understanding a corpus. It indexes code, text documents and database schemas from one or several folders into one SQLite map, extracts people, systems, concepts, processes and steps with a local Ollama model, and shows a ranked map, a knowledge graph, Journeys and a retrieval panel with provenance on every item. The same index is served to coding agents over MCP; that side is frozen.

Today the truth about it lives in three places: a 200-line README that is an install-and-usage manual, 29 dated design specs and plans under `docs/superpowers/` that are amended in place, and `eval/README.md`, which holds every measured result and the rules the measurements follow. None of it is shaped for an agent that has to change the code without breaking an invariant, which is the first audience.

Decisions from the brainstorm (Jonas, 2026-10-30):

- The bundle becomes the truth; the README shrinks to a pointer; specs and plans freeze as cited history; the eval README stays the record of runs.
- Readers, ranked: (1) Jonas, running the tool on his own corpora and judging it by the walks and tier one; (2) his agents changing singularrag itself; (3) his agents using the MCP tools from another repository. Not operators, not Rust integrators.
- Six closed concept types, lint-enforced. Frontmatter beyond `type` is kept only where a query or the lint uses it. Staleness is computed from git, not declared, and a stale concept fails CI with two ways out.
- Layout by type under a repository-root `knowledge/`.
- Nothing is sensitive; rulings and eval notes are rewritten in plain declarative prose, and Jonas's personal vault is never named as a corpus.
- Inspiration taken from the singularskills docs app (`~/sites/metapowers/apps/docs`): a closed kind enum enforced at the schema layer, scripts shipped with fixtures and tests, a one-sentence description on every page. Set aside as presentation: `meta.json` ordering, icons, root sections, kind-to-template mapping, search.

## What OKF requires and leaves open

Checked against `SPEC.md` in `googlecloudplatform/open-knowledge-format` (the current text is v0.2, which carries v0.1 forward unchanged and adds optional families). Required: every non-reserved `.md` has a YAML frontmatter block with a non-empty `type`. Recommended: `title`, `description`, `resource`, `tags`. Optional v0.2 families: `sources` (entries need `resource`), `generated {by, at}`, `verified [{by, at}]`, `status` (`draft | stable | deprecated`), `stale_after`. Reserved at any level: `index.md` (no frontmatter, sections of `* [Title](link) - description`) and `log.md` (chronological history). The root `index.md` may carry `okf_version`. Conformance is permissive: consumers must not reject unknown types, unknown keys, broken links or missing indexes. Left open, and decided here: the taxonomy, the directory layout, the link syntax, what keeps the bundle truthful, and any linter (the reference tooling is a Python agent whose validator checks `type` only).

## 1. Location and tree

```
knowledge/
  index.md          # bundle root: the one-paragraph "what it is", okf_version, a hand-written reading
                    # order, then the generated listing of the six directories
  log.md            # one line per change to the bundle, newest first
  lint.ts           # the lint, --fix and --check (§6); lint.test.ts and __fixtures__/ beside it
  gen-cli.ts        # regenerates interfaces/cli.md from the binary's --help
  __fixtures__/     # one conformant bundle and one bundle per failure class, for the tests
  components/       # Component: one file per architecture unit with one responsibility
  schemas/          # Schema: one file per data shape the code reads or writes
  interfaces/       # Interface: one file per MCP tool, CLI command group, HTTP route group, UI view
  runbooks/         # Runbook: one file per procedure with commands and expected output
  decisions/        # Decision: one file per ruling that constrains future work
  terms/            # Term: one file per glossary word, short, linked from everywhere
```

`knowledge/` sits at the repository root, not under `docs/`, because `docs/` already means dated superpowers history here and an agent's first `ls` should see the bundle. Each of the six directories holds its own generated `index.md`.

## 2. The type taxonomy

Six closed values, Title Case. Adding a type means editing the lint's list in the same commit. Directory and `type` must agree.

| type | one sentence | example concept |
|---|---|---|
| `Component` | A unit of the architecture with one responsibility and an interface callers use by name. | `components/indexer.md`: the walk, the schema-then-code phases, the per-file vocabulary stamp, deadlines and the advisory lock. |
| `Schema` | A data shape the code reads or writes, with its invariants. | `schemas/map-toml.md`: pins, excludes, notes, boundaries and deny patterns, and who writes each. |
| `Interface` | Something a person or agent calls: an MCP tool, a CLI command group, an HTTP route group, a UI view. | `interfaces/mcp-tools.md`: the six tools, their arguments and results, the frozen status, the byte-identical description tests. |
| `Runbook` | A procedure with commands and the output that says it worked. | `runbooks/re-extract-a-corpus.md`: `serve --no-open` until `doctor` reports pending 0, what a failed row means, how long it takes. |
| `Decision` | A ruling that constrains future work, with its context, the alternatives set aside, what it costs and when to revisit. | `decisions/tables-as-symbols.md`: database tables enter the index as symbols, not knowledge-graph entities. |
| `Term` | A glossary word the other concepts use, defined once. | `terms/seed.md`: a symbol the ranking starts from because the query, an entity or an embedding named it. |

## 3. Frontmatter schema

*Amended 2026-12-27 (final review).* `description` is at most 160 characters, 160 included. `verified` is required for `stable` except on `interfaces/cli.md`, the one generated concept.

| key | required | value | the question it answers |
|---|---|---|---|
| `type` | yes | one of the six | which kind of knowledge is this |
| `title` | yes | short noun phrase, the H1 | what is it called |
| `description` | yes | one sentence, under 160 characters, no newline | what does it do (every `index.md` entry is built from it) |
| `status` | yes | `draft` \| `stable` \| `deprecated` | can I rely on it |
| `verified` | yes when `stable` | list of `{by: human:jonas, at: YYYY-MM-DD}` | when did a person last check the text against the code |
| `resource` | yes for Component, Schema, Interface, Decision | one repo-relative path: a source file, or `file#heading` for a spec section | where do I go to change this, or where was it decided |
| `sources` | optional | list of `{resource, title?}`; repo-relative paths or URLs | what else must I read, what does this rest on |
| `tags` | optional | free short strings | cross-cutting queries (`ollama`, `sqlite`, `walks`, `a11y`) |
| `generated` | only on generated concepts | `{by: process:<name>, at: <instant>}` | do not hand-edit |

Refused, with the reason: `owner` (one developer), `related` (body links carry it and the lint extracts them), `stale_after` (a guess; the git comparison is a fact), `id` (the path is the identity). Runbooks and Terms need no `resource`: a Runbook's commands are its truth and a Term is a definition. Staleness (§6) is computed over `resource` and every `sources` entry that is a repository path.

## 4. Conventions

**File names.** Kebab-case nouns; the slug is the concept's identity and never changes once linked (`components/indexer.md`, `schemas/map-toml.md`, `interfaces/mcp-repo-map.md`, `decisions/per-file-vocabulary-stamp.md`, `terms/seed.md`). No dates in names; dates live in `log.md` and `verified`.

**Links.** Plain relative Markdown links with the `.md` extension (`[indexer](../components/indexer.md)`), so GitHub renders them, agents open them, and phase 2 rewrites them mechanically. No wiki links, no bare slugs. Code is named in backticks in bodies; the pointer to code is `resource` or `sources`, never a body link.

**Body shape.** Every concept opens with one or two paragraphs that stand alone, then the headings of its type, which the lint checks for presence:

- Component: `## Responsibility`, `## Interface`, `## Depends on`, `## Invariants`, `## Related`.
- Schema: `## Shape`, `## Written by / Read by`, `## Invariants`, `## Related`.
- Interface: `## Contract`, `## Example`, `## Related`.
- Runbook: `## When`, `## Steps`, `## Checks`, `## Related`.
- Decision: `## Decision`, `## Context`, `## Alternatives set aside`, `## Consequences`, `## Related`.
- Term: the definition paragraph and `## Related`.

No H1 in the body; `title` is the H1. `## Related` lists links to the concept's schemas, interfaces, decisions and terms; the lint warns on a Component with an empty one.

**`index.md`.** One per directory and one at the root, generated by `lint.ts --fix` from `title` and `description`, OKF bullet form, sorted by title. The root index keeps a hand-written header (the paragraph, `okf_version: "0.2"`, the reading order) above a `<!-- generated -->` marker; the generator rewrites only what follows.

**`log.md`.** Hand-written, newest first, `- YYYY-MM-DD <what changed, which concepts>`, in the PR that makes the change. Bundle changes only; code history is git.

*Amended 2026-12-27 (Task 5).* A generated concept is checked against the binary, not by date; only `interfaces/cli.md` may be generated.

**Generated content.** Two things: every `index.md`, and `interfaces/cli.md`, which `gen-cli.ts` builds from `singularrag --help` and each subcommand's `--help`, stamped `generated: {by: process:okf-gen-cli, at}`. Everything else is hand-written. A generated concept carries no `verified` and is never stale by date: `--with-binary` compares it with what the binary would generate now, ignoring `generated.at`. `interfaces/cli.md` is the only concept that may carry `generated`, so no hand-written text escapes a person's verification.

**Tone.** Declarative present tense. State the rule, then the reason, then the cost. No session history, no "we decided"; a Decision has a `## Context` for that.

## 5. Not in the bundle

*Amended 2026-12-27 (final review).* The living statement of the bundle's rules is `knowledge/runbooks/maintain-the-bundle.md`; this design remains history.

| content | where it lives | why |
|---|---|---|
| Dated specs and plans | `docs/superpowers/specs/`, `docs/superpowers/plans/`, frozen; cited by `sources` | history, not current truth; the Decision concepts carry what still binds |
| Eval run tables, `eval/runs/` | `eval/README.md`; the rules they encode become Decisions that link back | numbers are a log; rules are knowledge |
| Install and quick start | the repository README, shrunk to the paragraph, install, and a pointer to `knowledge/index.md` | first thing a newcomer reads on GitHub |
| Changelog | git history; `log.md` records changes to the bundle only | |
| Rustdoc, generated route lists | `cargo doc` on demand; Interface concepts describe contracts in prose and point at the file | |
| Tutorials, screenshots, marketing | none; phase 2 if ever | presentation |
| Session ledgers, memory files, scratch | never | |

**Discovery.** The README shrink above, and a three-line `AGENTS.md` at the repository root: what the bundle is, start at `knowledge/index.md`, run `bun knowledge/lint.ts` before committing a change under `knowledge/`.

## 6. Validation

*Amended 2026-10-30 (plan).* Bun 1.4 parses YAML natively; the lint has no package.json.

*Amended 2026-12-27 (Task 5).* E10 and W6 to W8 added; the errors and the staleness rule restated as the lint applies them.

*Amended 2026-12-27 (final review).* New rules: a shallow clone skips the staleness check with W7, as no history does; a `resource` or `sources` path that exists but is not tracked by git is error 5; a file that is not Markdown, the bundle's own tooling at its root aside, and a `log.md` or `index.md` where none belongs, are error 2; a required section with nothing in it is error 7. Error 8 on `log.md`: its entries are newest first and carry real dates.

**Command.** `bun knowledge/lint.ts` reads every `.md` under `knowledge/`, exits 1 on any error, prints warnings without failing. `--fix` rewrites every `index.md` from frontmatter. `--check` is `--fix` without writing and fails when a regenerated index would differ. `--with-binary <path>` additionally regenerates `interfaces/cli.md` in memory and fails if the committed file differs. No dependencies: frontmatter is parsed with `Bun.YAML` (Bun 1.4). Tests: `bun test knowledge/` over `knowledge/__fixtures__/`: one conformant bundle, one bundle per error class below, each test asserting the error code and the file it names.

**Errors** (conformance failures; CI red):

1. A non-reserved `.md` without a parseable frontmatter block, or missing `type`, `title`, `description` or `status`.
2. `type` outside the six, or not matching its directory; a concept file outside the six directories; a file name that is not kebab-case.
3. `description` over 160 characters or containing a newline.
4. A `stable` concept without `verified` (`interfaces/cli.md` with a well-formed `generated` excepted); a `verified` entry without `by` or `at`; `at` not a date; an `at` more than a day in the future; `generated` on any concept but `interfaces/cli.md`, or without `by` and `at`.
5. A Component, Schema, Interface or Decision without `resource`; any `resource` or repository-path `sources` entry that does not exist in the checkout. Paths match in exact case, so that a case-insensitive disk does not pass what CI fails.
6. A relative link whose target does not exist, in exact case.
7. A required heading for the type missing.
8. An `index.md` that differs from the generated one; a `log.md` line not matching `- YYYY-MM-DD `.
9. **Stale:** a `stable` concept whose `resource` or any repository-path source changed after its verification. A date-only `verified.at` is fresh when it is on or after the committer-local date of the last commit to the path (`git log -1 --format=%cI -- <path>`); a full instant is compared as an instant. Uncommitted changes count as changed today. The two ways out are a fresh `verified` entry after re-reading the concept, or `status: draft`. `draft`, `deprecated` and generated concepts are exempt. CI checks out with full history. The gate assumes merge commits: squash and rebase merges re-date commits. A branch change merged after a later verification reads as fresh.
10. Under `--with-binary`: `interfaces/cli.md` is missing or differs from what the binary generates (`generated.at` aside), or cannot be generated, a run over ten seconds included.

**Warnings:** a tag used by one concept; a concept no other concept links to (root index excluded); a `draft` older than 90 days by its newest `verified` or, absent that, its first git commit; a body over 400 lines; a Component whose `## Related` is empty; a reference-style link, which is not checked (W6); no git history, so staleness was not checked (W7); `interfaces/cli.md` linted without `--with-binary`, so not compared (W8).

*Amended 2026-12-27 (final review).* There is no separate job. `bun test knowledge/` runs early in the existing `build` job, and the lint runs once, after the cargo build, as `bun knowledge/lint.ts --check --with-binary target/debug/singularrag`. A cargo failure therefore hides the lint's results.

**CI.** A `knowledge` job in the existing GitHub Actions workflow: checkout with `fetch-depth: 0`, `bun test knowledge/`, `bun knowledge/lint.ts --check`. The Rust job gains one step after its build: `bun knowledge/lint.ts --check --with-binary target/debug/singularrag`.

**What a conformance failure means.** Any error above. Warnings never block. A PR that changes code under a `stable` concept's `resource` or sources must touch that concept (re-verify or draft) in the same PR; that is the whole discipline.

## 7. Seed concepts, in writing order

*Amended 2026-12-27 (final review).* How a concept is added, promoted and demoted is stated in `knowledge/runbooks/maintain-the-bundle.md`; this section remains the plan of the first wave.

1. `components/indexer.md` (`crates/singularrag-core/src/index.rs`): walk, schema-then-code phases, the per-file vocabulary stamp, deadlines, the advisory lock.
2. `components/store.md` (`crates/singularrag-core/src/store/mod.rs`): SQLite, `schema_version` and the rebuild, the three caches and `cache_version`.
3. `schemas/index-tables.md` (`crates/singularrag-core/src/store/schema.rs`): every table, one line each, with its invariants.
4. `components/ranking.md` (`crates/singularrag-core/src/rank.rs`): FTS hits, PageRank over refs, knowledge seeds, budget fit, reasons.
5. `components/map.md` (`crates/singularrag-core/src/map.rs`): the `repo_map` text, header segments, freshness.
6. `components/knowledge-layer.md` (`crates/singularrag-core/src/knowledge.rs`): Ollama, the queue and ticks, claims, entities, embeddings, caches.
7. `components/journeys.md` (`crates/singularrag-core/src/journeys.rs`): processes, steps, roles, implemented-by.
8. `components/extraction.md` (`lang.rs`; sources `doc.rs`, `schema.rs`): the three categories, code tags, document sections and mentions, schema parsers and table mentions.
9. `interfaces/mcp-tools.md` (`crates/singularrag/src/mcp/server.rs`): six tools, arguments, results, frozen, the byte-identical tests.
10. `interfaces/http-api.md` (`crates/singularrag/src/serve/mod.rs`): routes, token, SSE.
11. `schemas/map-toml.md` and `schemas/workspace-toml.md` (`crates/singularrag-core/src/config.rs`, `workspace.rs`).
12. `components/walks.md` (`crates/singularrag/src/walk.rs`; source `singularrag-core/src/walks.rs`) and `runbooks/run-the-walks.md`: kinds, graders, the gate rule, corpora and pins, commands and expected footers.
13. `decisions/the-person-is-the-user.md` (`docs/superpowers/specs/2026-10-12-singularrag-walks-design.md#1-product-statement`): the reframe, tier two retired, the evidence pointer into the eval README.
14. `decisions/tables-as-symbols.md` and `decisions/per-file-vocabulary-stamp.md` (the schema spec, §context and §3).
15. `runbooks/re-extract-a-corpus.md` and `runbooks/pin-a-corpus.md`.

Alongside: ten Terms as one batch (`symbol`, `section`, `ref`, `seed`, `budget`, `reason`, `retrieval`, `freshness`, `hop`, `step`), and the generated `interfaces/cli.md`.

Second wave, out of this plan: the UI views, hook and `init`, the bench, the remaining decisions (string-content noise rule, Drizzle deferred, map stays file-level, six tools frozen, never edit a question id, price-weighted cost), the eval rules as Decisions.

Every first-wave concept is written `status: draft`, verified against the code by Jonas, then promoted to `stable` with a `verified` entry. An agent may write drafts and may move a concept back to `draft`; only a human promotes.

## 8. Phase 2 contract and open questions

**What the Fumadocs site must respect:**

1. The bundle stays plain `.md` with OKF frontmatter. The site reads it in place or copies it at build time; it never forks it, and never adds `.mdx`, components or presentation files inside `knowledge/`.
2. Navigation (`meta.json`, ordering, separators, icons) is derived from each directory's `index.md` by a build script in the site, not stored in the bundle.
3. *Amended 2026-12-30 (Fumadocs site design).* One concept template serves the six types: a typed header, then the body as written, with the headings in §4 as the on-page contents list. Originally: six templates with those headings as slots.
4. Relative `.md` links are rewritten at build time; the bundle does not change for the site.
5. `status`, `verified` and lint-computed staleness are display facts the site may show (a banner on stale or draft); the site never edits them.
6. Search indexes `title` and `description` first, bodies second.
7. The site's build runs `bun knowledge/lint.ts --check` and fails on a non-conformant bundle.

**Open questions, with the proposed answer the plan assumes:**

- `okf_version` is declared `"0.2"` because the lifecycle fields are v0.2 families. A strict v0.1 bundle would carry the same keys as producer extensions, which the spec allows; the files are identical either way. Proposed: declare 0.2.
- Whether Decisions should over time replace the amendment notes now written into the specs, or the specs stay frozen with them. Proposed: frozen.
- Who verifies: proposed a human for `stable`; an agent may only write drafts or demote to `draft`.
- Whether the UI views deserve Interface concepts in wave one. Proposed: wave two; the walks already define what the views must show.

## 9. Testing

*Amended 2026-12-27 (final review).* The deliberately failing PR is replaced by a local proof, recorded during execution: a broken heading in a concept fails `bun knowledge/lint.ts --check` with E7, and restoring it passes. The owner's rule is that CI is not used to find out whether something works. To be confirmed by the owner.

The lint's fixture tests (one per error class, the conformant bundle, `--fix` idempotence, `--check` on a drifted index, the staleness check against a fixture repository with two commits); `gen-cli.ts` against a fake `--help`; the CI job itself proven by one deliberately failing PR before the branch merges. The concepts are verified by reading, not by tests: each is checked against its `resource` by Jonas before promotion.

## 10. Non-goals

The Fumadocs site. Publishing the bundle anywhere but this repository. Rustdoc. A changelog. Concepts for the second-wave list. Any automation that edits concept bodies.
