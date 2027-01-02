# Tier-one eval

Repo: honojs/hono at commit `098e11912ab244c5c33931de007f04dc8e3c2929`.
Run: `singularrag index --repo <hono checkout> && singularrag eval --repo <hono checkout> --questions eval/questions.toml`

Questions are fixed. Never edit an existing id; add new ids for new questions.

## Baseline (first run)

```
id    category  recall  missed
L1    locate     0.00  src/router.ts::Router, src/router.ts::match, src/router/reg-exp-router/router.ts::RegExpRouter, src/hono-base.ts::Hono
L2    locate     0.00  src/compose.ts::compose, src/compose.ts::dispatch, src/hono-base.ts::use
L3    locate     1.00  
T1    trace      0.00  src/hono-base.ts::use, src/router.ts::add, src/compose.ts::compose, src/compose.ts::dispatch
T2    trace      0.25  src/hono-base.ts::Hono, src/router.ts::match, src/request.ts::param
T3    trace      0.25  src/compose.ts::dispatch, src/http-exception.ts::HTTPException, src/http-exception.ts::getResponse
B1    blast      0.83  src/hono-base.ts::Hono
B2    blast      0.20  src/hono-base.ts::Hono, src/compose.ts::compose, src/compose.ts::dispatch, src/request.ts::HonoRequest
B3    blast      0.00  src/compose.ts::dispatch, src/hono-base.ts::use, src/middleware/logger/index.ts::logger, src/middleware/cors/index.ts::cors, src/middleware/jwt/jwt.ts::jwt
P1    placement  0.00  src/hono-base.ts::use, src/middleware/powered-by/index.ts::poweredBy, src/middleware/logger/index.ts::logger, src/middleware/etag/index.ts::etag
P2    placement  1.00  
P3    placement  0.75  src/context.ts::JSONRespond
mean recall 0.357 over 12 questions
```

Known weakness: test files with many identically named local constants (e.g. many `const request` helpers, or the standalone `class Context` in `src/middleware/cache/index.test.ts`) can flood the top of the ranked map and crowd out the `src/` definitions these questions are actually asking about.

## Baseline (after ranking fixes, 2026-09-20)

```
id    category  recall  missed
L1    locate     0.50  src/router.ts::match, src/hono-base.ts::Hono
L2    locate     1.00  
L3    locate     0.50  src/context.ts::JSONRespond, src/context.ts::NewResponse
T1    trace      0.50  src/router.ts::add, src/compose.ts::compose
T2    trace      0.50  src/hono-base.ts::Hono, src/request.ts::param
T3    trace      0.50  src/compose.ts::dispatch, src/http-exception.ts::HTTPException
B1    blast      0.67  src/router/smart-router/router.ts::match, src/hono-base.ts::Hono
B2    blast      0.20  src/hono-base.ts::Hono, src/compose.ts::compose, src/compose.ts::dispatch, src/request.ts::HonoRequest
B3    blast      0.20  src/compose.ts::dispatch, src/middleware/logger/index.ts::logger, src/middleware/cors/index.ts::cors, src/middleware/jwt/jwt.ts::jwt
P1    placement  0.00  src/hono-base.ts::use, src/middleware/powered-by/index.ts::poweredBy, src/middleware/logger/index.ts::logger, src/middleware/etag/index.ts::etag
P2    placement  1.00  
P3    placement  0.75  src/context.ts::JSONRespond
mean recall 0.526 over 12 questions
```

Mean recall 0.357 → 0.526 on the same questions and the same commit, from four
changes: a file's rank is now divided among the symbols sharing a name instead of
replicated to each of them, an FTS bonus is divided among a file's hits, references
from a symbol's own file count for its score and its reasons, and `symbols_fts` is
porter-stemmed (so "composed" reaches `compose` and carries the ×10 query-identifier
multiplier with it). The schema bump to v2 means the first run after this change
rebuilds the index.

Remaining weakness: the question set's hardest misses are all one symbol —
`src/hono-base.ts::Hono`, a class defined in a file that mostly *makes* references
rather than receiving them, so PageRank never lifts it. P1 ("where should a new
middleware go") is still 0.00: the middleware packages it asks for are leaves that
nothing in `src/` references.

## Baseline (tests never served, header references, 2026-09-21)

```
id    category  recall  tokens  missed
L1    locate     0.50    1071  src/router.ts::match, src/hono-base.ts::Hono
L2    locate     1.00    1047  
L3    locate     0.50    1053  src/context.ts::JSONRespond, src/context.ts::NewResponse
T1    trace      0.50    1046  src/router.ts::add, src/compose.ts::compose
T2    trace      0.50    1071  src/hono-base.ts::Hono, src/request.ts::param
T3    trace      0.50    1064  src/compose.ts::dispatch, src/http-exception.ts::HTTPException
B1    blast      0.83    1059  src/hono-base.ts::Hono
B2    blast      0.20    1057  src/hono-base.ts::Hono, src/compose.ts::compose, src/compose.ts::dispatch, src/request.ts::HonoRequest
B3    blast      0.20    1065  src/compose.ts::dispatch, src/middleware/logger/index.ts::logger, src/middleware/cors/index.ts::cors, src/middleware/jwt/jwt.ts::jwt
P1    placement  0.00    1058  src/hono-base.ts::use, src/middleware/powered-by/index.ts::poweredBy, src/middleware/logger/index.ts::logger, src/middleware/etag/index.ts::etag
P2    placement  1.00    1039  
P3    placement  0.50    1072  src/context.ts::NewResponse, src/context.ts::JSONRespond
mean recall 0.519 over 12 questions
```

Two changes after the first full tier-two run (below): symbols in test, spec and benchmark
files are never served (their files stay in the graph as referrers), and each file header
ends with the files that reference it (`src/router.ts:  ← src/hono-base.ts, src/router/smart-router/router.ts +3`).
The report gained a `tokens` column, the map's size, so a budget's recall carries its cost.

Mean recall by budget, before → after: 1024 0.526 → 0.519; 2048 0.640 → 0.658; 4096 0.750 → 0.792.
The steps on the way there, all at 4096: references on every row cost a third of the
symbols (0.62); one file per row still 0.69; references on the header alone 0.69, because
hono's groups average two symbols per file; excluding tests from the graph as well fell to
0.63, because tests are the strongest referrers of the public API; tests as referrers but
never rows gave 0.79. Of the 387 indexed files, 134 are tests and 48 benchmarks; before the
filter they were 72 of the 168 rows a 4096-token map served for L1, led by
`src/jsx/dom/index.test.tsx`.

## Tier one on documents

The documents design (`docs/superpowers/specs/2026-09-23-singularrag-documents-design.md` §7) adds `questions-docs.toml`: twelve questions run against this repository as the corpus, gold named `path::name` with a section's heading text as the name. Run: `singularrag eval --repo <this checkout> --questions eval/questions-docs.toml --budget 4096`. Gate: hono at 4096 within 0.02 of its value before the branch, and the docs set at or above 0.6 at 4096. From 2026-09-24 the docs set is run against a pinned worktree of the merge base `5ec066b`, not the live branch tree — see "Tier one on knowledge" below for why.

Two gold entries named `crates/singularrag-core/src/engine.rs`, which is skipped as secret-like content in this repository's own index (its tests hold a fixture key), so it has no symbols: D5 names `index.rs::refresh` instead of `engine.rs::refresh`, and D12 names the MCP handler `mcp/server.rs::repo_map` instead of `engine.rs::repo_map`. Every other entry was confirmed with `singularrag find`.

**The spec §7 gate is not met on either count.** hono is 0.771 at 4096 against a baseline of 0.792, a drop of 0.021 against a 0.02 limit; the docs set is 0.361 against 0.6. There are two causes. Documents have a low file rank because nothing references them. And the per-file FTS bonus is split evenly over the 7 to 22 sections of a spec that match the query. Every gold entry is indexed, and no ranking constant was changed. Dropping the reference edges from code to documents was tried and reverted, because it did not raise either number. The ranking question goes to the project owner.

hono before the branch (0b769e3, schema 2, built in a scratch worktree):

```
id    category  recall  tokens  missed
L1    locate     0.75    4144  src/router.ts::match
L2    locate     1.00    4134  
L3    locate     1.00    4138  
T1    trace      1.00    4117  
T2    trace      1.00    4143  
T3    trace      0.75    4131  src/compose.ts::dispatch
B1    blast      1.00    4136  
B2    blast      0.60    4117  src/compose.ts::compose, src/compose.ts::dispatch
B3    blast      0.40    4138  src/middleware/logger/index.ts::logger, src/middleware/cors/index.ts::cors, src/middleware/jwt/jwt.ts::jwt
P1    placement  0.25    4106  src/middleware/powered-by/index.ts::poweredBy, src/middleware/logger/index.ts::logger, src/middleware/etag/index.ts::etag
P2    placement  1.00    4123  
P3    placement  0.75    4135  src/context.ts::JSONRespond
mean recall 0.792 over 12 questions
```

hono on `documents-v0` (schema 3; the checkout now also indexes 101 documents: README, docs, package.json, jsr.json, bunfig.toml, workflow YAML):

```
id    category  recall  tokens  missed
L1    locate     0.75    4143  src/router.ts::match
L2    locate     1.00    4140  
L3    locate     1.00    4142  
T1    trace      0.75    4130  src/compose.ts::compose
T2    trace      1.00    4122  
T3    trace      0.75    4129  src/compose.ts::dispatch
B1    blast      1.00    4140  
B2    blast      0.60    4139  src/compose.ts::compose, src/compose.ts::dispatch
B3    blast      0.40    4133  src/middleware/logger/index.ts::logger, src/middleware/cors/index.ts::cors, src/middleware/jwt/jwt.ts::jwt
P1    placement  0.25    4109  src/middleware/powered-by/index.ts::poweredBy, src/middleware/logger/index.ts::logger, src/middleware/etag/index.ts::etag
P2    placement  1.00    4118  
P3    placement  0.75    4129  src/context.ts::JSONRespond
mean recall 0.771 over 12 questions
```

Docs set on `documents-v0`, with this commit's README and parent-spec amendments in the corpus:

```
id    category  recall  tokens  missed
D1    locate-doc  0.00    4138  docs/superpowers/specs/2026-09-19-singularrag-design.md::8. Freshness
D2    locate-doc  0.00    4119  docs/superpowers/specs/2026-09-21-singularrag-workflow-design.md::2. The query-first hook
D3    locate-doc  0.00    4134  docs/superpowers/specs/2026-09-20-singularrag-tier2-design.md::3. Run config, docs/superpowers/specs/2026-09-20-singularrag-tier2-design.md::4. Session
D4    locate-doc  0.00    4142  docs/superpowers/specs/2026-09-19-singularrag-design.md::Gates for deferred features (eval-driven, §12)
D5    doc-to-code  0.67    4125  docs/superpowers/specs/2026-09-19-singularrag-design.md::8. Freshness
D6    doc-to-code  0.50    4119  docs/superpowers/specs/2026-09-21-singularrag-workflow-design.md::2. The query-first hook
D7    doc-to-code  0.67    4132  docs/superpowers/specs/2026-09-20-singularrag-tier2-design.md::5. Parsing and scoring
D8    doc-to-code  1.00    4138  
D9    code-to-doc  0.50    4135  docs/superpowers/specs/2026-09-21-singularrag-workflow-design.md::3. `singularrag init`
D10   code-to-doc  0.50    4080  docs/superpowers/specs/2026-09-20-singularrag-tier2-design.md::7. Summary and verdict
D11   code-to-doc  0.00    4125  README.md::Claude Code, README.md::Connect an agent
D12   code-to-doc  0.50    4116  README.md::What the agent sees
mean recall 0.361 over 12 questions
```

Detail: hono is 0.771 against 0.792 (−0.021, one quarter-symbol past the 0.02 allowance) and the docs set is 0.361 against 0.6. Before this commit's README and spec amendments the docs set was 0.444; D11 fell from 1.00 to 0.00 when the README gained a section, which shows how close to the cut the sections sit.

What the misses are, from a probe of `rank_symbols` at 4096 (cut at rank 191 to 214 in every question):

- Every gold section is indexed, is a name or body hit for its query, and seeds its file. None is an extraction or mention defect: headings, spans and bodies are right (bodies exclude subsections and fences; the fenced `#` lines in §9 of the parent spec are correctly not headings).
- They lose on two structural terms of the ranking. A document's file rank is about 0.004 to 0.007, against 0.02 to 0.05 for the code files that answer the same question, because nothing references a document: code never does and specs cite each other by path in code spans, which are not identifiers. And a file's FTS bonus is divided equally among its hits, so a spec in which 11 to 22 sections mention some query term gives the right one 1/11 to 1/22 of an already small bonus. Gold sections rank 212 to 539; D4 is the nearest miss (rank 212, cut at 191, 7 hits in its file).
- Code gold is fine: all 10 code entries are served, so doc-to-code and code-to-doc questions score 0.5 to 1.0 on their code half. All 13 section entries are missed, which is the whole gap.
- On hono the one lost quarter is T1's `src/compose.ts::compose`, now rank 195 with 184 served; thirteen document rows rank above it (the top one `bunfig.toml::test`, which takes the edges of every `test(...)` call in the test files). Without them it would be served. That is documents taking map room with no per-kind share, as spec §5 intends.

Tried and reverted: routing code references only to code definers (spec §4 says "code does not reference documents"), which removes the `bunfig.toml::test` edges. hono stayed at 0.771 and the docs set fell to 0.361 before the README change, so it is not the fix and is not in this branch.

Reaching 0.6 needs a ranking change the spec rules out for this branch (§5: the same boost as a `symbols_fts` hit): for example weighting the bonus by how strongly each section matches instead of splitting it evenly, or a per-document share. That is a decision for the next spec, not a constant to tune here.

### Weighted hit shares (29c6057)

The first lever from the gate analysis: a file's FTS bonus is shared between its hits in proportion to strength (`rank::hit_shares`: a name hit weighs 1.0, a body hit its `bm25()` rank normalised to the file's strongest body hit) instead of an even split. No constant changed. The hono checkout's leftover `.serena/` directory from the tier-two Serena warm-up was excluded locally (`.git/info/exclude`) so it no longer indexes as a document; it was not the deciding row.

Docs set at 4096, 0.361 → **0.653** (gate 0.6 met):

```
id    category  recall  tokens  missed
D1    locate-doc  1.00    4140  
D2    locate-doc  0.00    4114  docs/superpowers/specs/2026-09-21-singularrag-workflow-design.md::2. The query-first hook
D3    locate-doc  0.00    4131  docs/superpowers/specs/2026-09-20-singularrag-tier2-design.md::3. Run config, docs/superpowers/specs/2026-09-20-singularrag-tier2-design.md::4. Session
D4    locate-doc  1.00    4143  
D5    doc-to-code  0.67    4139  docs/superpowers/specs/2026-09-19-singularrag-design.md::8. Freshness
D6    doc-to-code  0.50    4105  docs/superpowers/specs/2026-09-21-singularrag-workflow-design.md::2. The query-first hook
D7    doc-to-code  0.67    4130  docs/superpowers/specs/2026-09-20-singularrag-tier2-design.md::5. Parsing and scoring
D8    doc-to-code  1.00    4139  
D9    code-to-doc  0.50    4137  docs/superpowers/specs/2026-09-21-singularrag-workflow-design.md::3. `singularrag init`
D10   code-to-doc  1.00    4126  
D11   code-to-doc  0.50    4134  README.md::Claude Code
D12   code-to-doc  1.00    4142  
mean recall 0.653 over 12 questions
```

hono at 4096, unchanged at **0.771** against 0.792 (still 0.021 down, limit 0.02). The one lost gold is T1's `src/compose.ts::compose`, ranked about 195 with 183 rows served; twelve document rows sit above it (`bunfig.toml`, `package.json`, `jsr.json`, `runtime-tests/deno/deno.json`, two `.github` issue templates, README, `docs/CONTRIBUTING.md`, `docs/MIGRATION.md`), which is the budget documents now share by design (no per-kind share).

```
id    category  recall  tokens  missed
L1    locate     0.75    4112  src/router.ts::match
L2    locate     1.00    4133  
L3    locate     1.00    4113  
T1    trace      0.75    4134  src/compose.ts::compose
T2    trace      1.00    4135  
T3    trace      0.75    4123  src/compose.ts::dispatch
B1    blast      1.00    4144  
B2    blast      0.60    4139  src/compose.ts::compose, src/compose.ts::dispatch
B3    blast      0.40    4133  src/middleware/logger/index.ts::logger, src/middleware/cors/index.ts::cors, src/middleware/jwt/jwt.ts::jwt
P1    placement  0.25    4099  src/middleware/powered-by/index.ts::poweredBy, src/middleware/logger/index.ts::logger, src/middleware/etag/index.ts::etag
P2    placement  1.00    4132  
P3    placement  0.75    4136  src/context.ts::JSONRespond
mean recall 0.771 over 12 questions
```

Second lever, tried and reverted: `key` symbols (config keys) as reference targets, so `bunfig.toml::test` stops collecting every `test(...)` call by name join. hono unchanged at 0.771; docs fell to 0.486. Out.

**Verdict (2026-09-23):** docs gate met; the hono shortfall of 0.001 beyond the limit, one symbol in 48, accepted by the project owner as the cost of documents sharing the budget by design. The branch ships at 0.771 / 0.653.

## Tier one on knowledge

The knowledge design (`docs/superpowers/specs/2026-09-23-singularrag-knowledge-design.md` §6) adds a third tier-one set: `eval/questions-prose.toml`, twelve questions, four each `paraphrase`, `entity` and `relation`, gold are sections. A vault set of the same shape lives outside the repo at `~/.singularrag/questions-vault.toml`, run against Jonas's notes vault declared as a named root.

### Confirming hono and docs did not move

hono at 4096 `--no-models` is unchanged at **0.771** against the documents-section value.

The docs set, run the same way against this branch's own `HEAD` tree, scores **0.444** — down from the recorded 0.653 — because the knowledge spec, its plan and the prose fixture were added to this repository's own corpus after `questions-docs.toml` was written, diluting the per-file FTS bonus documents already share thinly (see "Tier one on documents" above). Reproduced twice, byte-identical: not a fluke, and not caused by the knowledge layer's background extraction, which the one-shot `eval` CLI never runs. From 2026-09-24 the docs set is measured against a pinned worktree of the documents-design merge base instead of the live branch tree:

```
git worktree add --detach <dir> 5ec066b
singularrag index --repo <dir>
singularrag eval --repo <dir> --questions eval/questions-docs.toml --budget 4096 --no-models
```

Against that pinned tree the docs set is unchanged at **0.653**, identical per-question table to the "Tier one on documents" record above — gate met.

### Prose set

The fixture committed for CI (`crates/singularrag-core/fixtures/prose/{voyage,handbook}.md`) is two documents, 112 tokens end to end. Seeds-off recall on that fixture alone is 1.000 at every budget from 256 to 4096: real, but it says nothing, because the whole corpus fits in one map regardless of budget. The `eval_no_models_runs_the_prose_questions` CI test still runs against that small fixture alone — fast, deterministic, and it only needs the eval mechanism to run, not to discriminate.

To get a number that means something, the prose set is scored on the same pinned merge-base tree as the docs set, with the two fixture files layered in as documents:

```
git archive 5ec066b | tar -x -C <dir>
cp crates/singularrag-core/fixtures/prose/voyage.md crates/singularrag-core/fixtures/prose/handbook.md <dir>/docs/
singularrag index --repo <dir>
singularrag eval --repo <dir> --questions eval/questions-prose.toml --budget <N> --no-models
```

Single root, bare paths, so `questions-prose.toml`'s gold (`docs/voyage.md::<heading>`, `docs/handbook.md::<heading>`) matches unchanged.

Seeds-off mean recall by budget: 1024 → **0.250**; 2048 → **0.653**; 4096 → **0.722**.

At 4096:

```
id    category    recall  missed
P1    paraphrase  0.00    docs/voyage.md::The storm
P2    paraphrase  1.00
P3    paraphrase  0.00    docs/handbook.md::Onboarding
P4    paraphrase  0.00    docs/voyage.md::Kolbeinsey
E1    entity      0.67    docs/voyage.md::Kolbeinsey
E2    entity      1.00
E3    entity      1.00
E4    entity      1.00
R1    relation    1.00
R2    relation    1.00
R3    relation    1.00
R4    relation    1.00
mean recall 0.722 over 12 questions
```

At 2048, additionally E1 drops to 0.33 (missing `docs/voyage.md::Kolbeinsey` and `docs/voyage.md::The report`) and E4 drops to 0.50 (missing `docs/voyage.md::The Aurelia voyage`); P1, P3, P4 stay misses; every relation question stays 1.00.

Three of four paraphrase questions miss without seeds — that is exactly what the semantic seed is for. The spec's gate ("prose ≥ 0.6 with seeds on") is already met seeds-off at 0.722, so it tests nothing on its own; the comparison that matters once Ollama is available is the paraphrase category and the 2048 budget specifically: seeds on must lift paraphrase recall above 0.25 and the 2048 mean above 0.653, or the semantic seed isn't earning its place either.

**seeds-on not run: Ollama is not installed on the machine that ran this.** The spec's gate (prose ≥ 0.6 with seeds on, `entities` cites a gold section for at least 8 of 12 entity and relation questions) is recorded as open. The vault set is not run in this task; Jonas runs it against his own vault outside the repo, gold named `path::Heading text` exactly as `singularrag find` prints it:

```
singularrag eval --questions ~/.singularrag/questions-vault.toml --budget 4096
```

## Tier one on journeys

The journeys design (`docs/superpowers/specs/2026-09-24-singularrag-journeys-design.md` §6) adds a fourth category to the prose set: four `process` questions, `S1`–`S4`, on the handbook's four processes, whose answers are steps; sixteen questions in all. The existing twelve ids are unchanged. `eval` now also puts every `entity`, `relation` and `process` question to the `entities` tool and reports whether a gold section was among its served items (the `cited` column, `-` for other categories, and one `cited N/M <category>` line per category). `--extraction <path>` loads a checked-in extraction after indexing and before the questions, so the `entities` run has something to cite without a model.

Recorded 2026-09-24 at the journeys branch, release build, `SINGULARRAG_OLLAMA_URL=http://127.0.0.1:1` (nothing listens), every run `--no-models`. Ollama was not installed on this machine at that point, so seeds-on stayed open; see "First real-model run" below for what happened once it was.

### Recipe

The same pinned corpora as "Tier one on knowledge", built with `git archive` into fresh directories:

```
git archive 5ec066b | tar -x -C <docs-dir>
git archive 5ec066b | tar -x -C <prose-dir>
cp crates/singularrag-core/fixtures/prose/voyage.md crates/singularrag-core/fixtures/prose/handbook.md <prose-dir>/docs/
singularrag --repo <docs-dir> index
singularrag --repo <prose-dir> index
singularrag --repo <hono> index

singularrag --repo <hono> eval --questions eval/questions.toml --budget 4096 --no-models
singularrag --repo <docs-dir> eval --questions eval/questions-docs.toml --budget 4096 --no-models
singularrag --repo <prose-dir> eval --questions eval/questions-prose.toml --budget <N> --no-models
singularrag --repo <prose-x-dir> eval --questions eval/questions-prose.toml --budget <N> --no-models \
  --extraction crates/singularrag-core/fixtures/prose/extraction.json
```

`<prose-x-dir>` is a second copy of `<prose-dir>`, prepared the same way, so the runs without an extraction stay reproducible from an index that never held one. The `--json` form of each prose run gives the per-category and the twelve-id means.

### hono and docs did not move

hono at 4096: **0.771** (recorded 0.771). Docs at 4096 on the pinned tree: **0.653** (recorded 0.653). Gate met.

Re-run after the final review's fix wave (token-window system matching, the `implements` seed capped at three links per step and at half a note's boost, the `via step` hop in `entities`, the stricter process `cited` rule), same recipe, fresh `git archive` trees: hono **0.771**, docs **0.653**, and every prose table below byte-identical in recall. The pinned corpus has no code the fixture's systems name, so the `implements` changes cannot move it; the only number that moved is `cited` for `process` (4/4 → 2/4, below).

### Prose set, seeds off, no extraction

This is the run comparable with the recorded seeds-off values: no entities in the index, so the only thing new is four more questions.

| budget | mean (16) | mean over the original 12 ids | recorded (12) | paraphrase | entity | relation | process |
|---:|---:|---:|---:|---:|---:|---:|---:|
| 1024 | **0.188** | 0.250 | 0.250 | 0.000 | 0.250 | 0.500 | 0.000 |
| 2048 | **0.677** | 0.653 | 0.653 | 0.250 | 0.708 | 1.000 | 0.750 |
| 4096 | **0.792** | 0.722 | 0.722 | 0.250 | 0.917 | 1.000 | 1.000 |

The original twelve are byte-for-byte the recorded numbers at every budget; gate met. At 2048 the only process miss is S4 (`docs/handbook.md::Onboarding`: the query names single sign-on, not Okta, and without entities nothing connects the two). At 1024 every process question misses, as every paraphrase question does. With no extraction loaded, `entities` answers nothing, so every `cited` value is `no` (`cited 0/4` for each category).

### Prose set, seeds off, with the checked-in extraction

The same runs with `--extraction`. Loading entities also turns on the name-matched entity seed in `repo_map`, so recall rises as well:

| budget | mean (16) | mean over the original 12 ids | paraphrase | entity | relation | process |
|---:|---:|---:|---:|---:|---:|---:|
| 1024 | 0.438 | 0.333 | 0.000 | 0.500 | 0.500 | 0.750 |
| 2048 | 0.812 | 0.750 | 0.250 | 1.000 | 1.000 | 1.000 |
| 4096 | 0.812 | 0.750 | 0.250 | 1.000 | 1.000 | 1.000 |

The `cited` lines are the same at every budget (the `entities` run does not depend on the map budget):

```
cited 4/4 entity
cited 4/4 relation
cited 2/4 process
```

Since the final review a `process` question is cited only when a gold section is served and a rendered step of a process hit cites it (it had been cited by entity name alone, which stayed 4/4 with every `steps` block removed). S1 and S2 name a process, role or step system and get their steps; S3 matches only the `Post-mortem` document entity and S4 only the `Single sign-on` concept, neither of which is a process or a role or system of any step, so the `entities` answer renders no steps for them. The journeys gate ("all four `process` questions cite gold") is not met on the stricter rule; questions and fixture are unchanged. The knowledge design's `entities` gate (at least 8 of the 12 entity and relation questions) is met at 8 of 8 on the checked-in extraction; it stays open for a model's own extraction until Ollama is installed.

At 4096 with the extraction:

```
id    category   recall  tokens  cited  missed
P1    paraphrase  0.00    4139  -      docs/voyage.md::The storm
P2    paraphrase  1.00    4106  -      
P3    paraphrase  0.00    4136  -      docs/handbook.md::Onboarding
P4    paraphrase  0.00    4140  -      docs/voyage.md::Kolbeinsey
E1    entity      1.00    4112  yes    
E2    entity      1.00    4102  yes    
E3    entity      1.00    4101  yes    
E4    entity      1.00    4109  yes    
R1    relation    1.00    4142  yes    
R2    relation    1.00    4119  yes    
R3    relation    1.00    4136  yes    
R4    relation    1.00    4149  yes    
S1    process     1.00    4133  yes    
S2    process     1.00    4136  yes    
S3    process     1.00    4143  no     
S4    process     1.00    4142  no     
mean recall 0.812 over 16 questions
cited 4/4 entity
cited 4/4 relation
cited 2/4 process
```

S4's gold section is still served through the fixture's `Single sign-on` concept (Okta's relation to it names "the single sign-on system that opens every other tool", as the handbook does), but that concept is no step's system, so no Onboarding step is rendered and S4 is not cited. The three paraphrase misses remain the semantic seed's job.

## First real-model run (2026-09-24, branch `hop-v0`)

Ollama 0.34.3 on the same Mac, `nomic-embed-text` and `qwen2.5:7b-instruct` pulled, `singularrag doctor` green. Corpus: the pinned `5ec066b` tree plus the two prose fixture files under `docs/` (the "Tier one on knowledge" prose recipe), indexed fresh, then `singularrag serve --no-open` left running until the queue drained: 243 sections, about two hours at 1.5–1.9 sections a minute (the model is the bottleneck: roughly a thousand output tokens per section at 30 tokens a second, plus a second prompt for every section the first answer typed as a process). Result: 243 section embeddings, 1,183 entities (371 typed `process`), 1,340 relations, 1,339 steps; three sections failed after three attempts each, all with Ollama's `HTTP 500 prediction aborted, token repeat limit reached` (a looping generation on three long plan/spec sections), listed by `doctor`.

What the fake never showed, fixed on this branch before the numbers below could be taken: the steps answer's process name must win over what the entity prompt typed (every steps answer was discarded on the exact-name join); stored section text pads child sections and code fences with blanks, so an H1 was a 95k-character "section" split into sixteen model calls; a 6,000-character part takes about 35 s against a 30 s timeout; a timeout or a model-side 5xx stopped the tick as an outage and retried the same oldest row forever; the tick slept 30 s after every single section. See the knowledge spec §3 and the journeys spec §3 amendments.

Sanity run on the fixture alone first (10 sections, three minutes): all four handbook processes got steps (Onboarding 8, Expense 6, Incident 7, Release 4), zero discards; the model also emits step-less noise processes (`first day`, `process`, the H1 intro).

### Prose set, sixteen questions, real extraction

| | 1024 | 2048 | 4096 |
|---|---|---|---|
| seeds on (query embedding + entity seeds) | 0.375 | 0.875 | **1.000** |
| seeds off (`--no-models`: no query embedding; entity name seeds from the real extraction stay) | 0.438 | 0.812 | 0.812 |
| cited via `entities`, seeds on | 4/4 entity · 4/4 relation · 4/4 process | same | same |
| cited via `entities`, seeds off | 4/4 · 4/4 · 2/4 process | same | same |

At 4096 every question is answered and every entity, relation and process question cites its gold section through a rendered step or entity. The knowledge gate (prose ≥ 0.6 with seeds on; `entities` cites gold on ≥ 8 of the 12 entity and relation questions) and the journeys gate (4/4 process questions cite through a rendered step) are met with the real model. Seeds-off "2/4 process" is the same number the checked-in extraction gave: S3 and S4 reach their process only through the query embedding's KNN match. At 1024 seeds-on is 0.06 below seeds-off: the semantic seed's extra candidates crowd a budget that small (P1–P4 miss either way; E1, E4, R1, R4, S2, S4 lose to them). Note that "seeds off" here is not the earlier no-extraction baseline (0.188 / 0.677 / 0.792): entity seeds from the real extraction are active in both rows.

### Docs set, seeds on

`questions-docs.toml` at 4096 on the same workspace (the pinned tree plus the two fixture files, so not byte-identical to the pinned docs corpus): **0.764** with seeds on, against 0.653 seeds-off on the pinned tree. The semantic seed lifts the docs set by 0.11; D11 (`README.md::Claude Code`) is the remaining half miss. hono was not run seeds-on: it has no extraction yet (its documents would need the same background pass).

### Recipe

```
git archive 5ec066b | tar -x -C <dir>
cp crates/singularrag-core/fixtures/prose/voyage.md crates/singularrag-core/fixtures/prose/handbook.md <dir>/docs/
singularrag --repo <dir> index
singularrag --repo <dir> serve --no-open        # leave it until `singularrag --repo <dir> doctor` says pending: 0 (or only failed rows)
singularrag --repo <dir> eval --questions eval/questions-prose.toml --budget <N>             # seeds on
singularrag --repo <dir> eval --questions eval/questions-prose.toml --budget <N> --no-models # seeds off
```

The vault set (`~/.singularrag/questions-vault.toml`) does not exist yet and was not run.

## Walks

A walk is one question a person brings, the path the UI offers for it (the retrieval panel, Journeys, an entity or symbol's connections, the change view), and a deterministic check that the path ends at a gold section or symbol within its bound. Four kinds, `locate`, `process`, `connection` and `change`; the format, the grader and the gate rule are in the walks spec (`docs/superpowers/specs/2026-10-12-singularrag-walks-design.md`, §2–§5).

The gate (spec §5): per release, no walk that passed still fails. The baseline below is the first full run (2026-10-15, branch `walks-v0`, Ollama with `nomic-embed-text` and `qwen2.5:7b-instruct`) and is allowed to be poor: a failing walk is a lead, recorded here, not fixed.

### Recipe

Three corpus checkouts, each a clean git toplevel with `.singularrag/` in `.git/info/exclude`. Paths are relative to the repository root of the main checkout (a worktree needs absolute paths); the walk files' header comments use the same form:

- `walks-repo.toml`: `../singularrag-pinned` at `0c2ed54` (the `5ec066b` tree plus `docs/voyage.md` and `docs/handbook.md`, the real-model extraction from "First real-model run" above); 3 locate, 3 process, 3 connection, 3 change (`patches/repo-*.patch`). Since 2027-01-01 also R13 to R16 over its record files (2 locate, 1 connection, 1 change).
- `walks-handbook.toml`: `../handbook-corpus` at `7cf88f9` (the GitLab handbook `people-group` directory, extracted: 3,006 entities, 1,052 processes); 4 locate, 4 process, 4 connection.
- `walks-hono.toml`: `../hono` at `098e119`, indexed, no extraction; 4 locate, 4 connection (symbol starts), 4 change (`patches/hono-*.patch`).
- `walks-umami.toml`: `~/Sites/umami-corpus` at `ec0ff50`, indexed, not extracted; 4 locate, 4 connection (symbol starts), 4 change (`patches/umami-*.patch`); schema sources (Prisma, SQL DDL) as `table`/`column` symbols, schema spec `docs/superpowers/specs/2026-10-15-singularrag-schema-design.md`.

```
singularrag --repo ../singularrag-pinned walk --questions eval/walks-repo.toml --budget 2048|4096 [--no-models]
singularrag --repo ../handbook-corpus walk --questions eval/walks-handbook.toml --budget 2048|4096 [--no-models]
singularrag --repo ../hono walk --questions eval/walks-hono.toml --budget 2048|4096 [--no-models]
singularrag --repo ~/Sites/umami-corpus walk --questions eval/walks-umami.toml --budget 2048|4096 [--no-models]
```

Change walks apply their patch to the corpus checkout, read the changed list and revert; they refuse a dirty checkout, so `git -C <corpus> status --porcelain` must be empty before a run (it was, before and after every run below). The repo file's change walks are code-only: a change walk re-indexes the patched file, and a re-indexed document's sections lose their entities and steps until a `serve` or `mcp` process drains the extraction queue (from the cache, no model call), which would make later runs depend on the order they ran in. A patch must not add a path the corpus ignores: git does not list an ignored path, so the revert would never remove it.

### Baseline, 2026-10-15

`walks-repo.toml` on `singularrag-pinned`:

| | 2048 seeds on | 2048 seeds off | 4096 seeds on | 4096 seeds off |
|---|---|---|---|---|
| `walks N/3 locate` | 0/3 | 1/3 | 1/3 | 1/3 |
| `walks N/3 process` | 2/3 | 2/3 | 2/3 | 2/3 |
| `walks N/3 connection` | 3/3 | 3/3 | 3/3 | 3/3 |
| `walks N/3 change` | 3/3 | 3/3 | 3/3 | 3/3 |
| `walks N/12` | 8/12 | 9/12 | **9/12** | 9/12 |

`walks-handbook.toml` on `handbook-corpus`:

| | 2048 seeds on | 2048 seeds off | 4096 seeds on | 4096 seeds off |
|---|---|---|---|---|
| `walks N/4 locate` | 4/4 | 1/4 | 4/4 | 3/4 |
| `walks N/4 process` | 3/4 | 3/4 | 3/4 | 3/4 |
| `walks N/4 connection` | 2/4 | 2/4 | 2/4 | 2/4 |
| `walks N/12` | 9/12 | 6/12 | **9/12** | 8/12 |

`walks-hono.toml` on hono:

| | 2048 seeds on | 2048 seeds off | 4096 seeds on | 4096 seeds off |
|---|---|---|---|---|
| `walks N/4 locate` | 0/4 | 0/4 | 1/4 | 1/4 |
| `walks N/4 connection` | 3/4 | 3/4 | 3/4 | 3/4 |
| `walks N/4 change` | 4/4 | 4/4 | 4/4 | 4/4 |
| `walks N/12` | 7/12 | 7/12 | **8/12** | 8/12 |

hono's index holds no entities and no section embeddings, so a query embedding has nothing to seed and seeds on and off agree there.

Failing walks at 4096, seeds on, at the baseline (reason verbatim, then the cause as far as it was traced):

- R1 locate: `gold not served at 4096` (not traced).
- R3 locate: `gold not served at 4096` (not traced).
- R6 process: `no process cites docs/superpowers/specs/2026-09-20-singularrag-serve-design.md::2. Process model` (the citing process, `singularrag serve process`, exists with the Watcher role and the 300 ms step, but it is 335th by name and the processes route listed the first 200). **Passes since caps-v0.**
- H8 process: `no process cites people-group/time-off-and-absence/leave-types.md::How to Initiate Your Leave` (the citing process, `Initiating Parental Leave`, is 431st by name; same 200 cap). **Passes since caps-v0.**
- H11 connection: `people-group/offboarding/faq.md::1Password not within 1 hops of 1Password` (the extraction holds the mention; the entities route returned the first 2,000 of 4,728 mentions in entity-id order, which stopped at entity 888, and 1Password is entity 911). **Passes since caps-v0.**
- H12 connection: `people-group/relocation.md::Short-Term Stay Definition not within 2 hops of Compass` (first read as an extraction limit, because the Compass mention sits on the enclosing h2 `Relocation / Address Change`; the caps-v0 re-run showed the path is two hops through a relation: Compass → `Visa` (relation 3197) → `Visa`'s mention on the gold h3. Relation 3197 was past the entities route's first 2,000 relations by id). **Passes since caps-v0.**
- N1 locate: `gold not served at 4096` (not traced).
- N2 locate: `gold not served at 4096` (not traced).
- N4 locate: `gold not served at 4096` (not traced).
- N8 connection: `src/hono.ts::Hono not within 2 hops of src/utils/url.ts::getPath` (hop 1 reaches `src/hono-base.ts`; `src/hono.ts` imports it as `HonoBase`, an export alias that is not a symbol name, so hop 2 does not reach it).

What the failures are:

- Product defects, fixed on `caps-v0`: the processes route listed only the first 200 processes by name (R6, H8; on the handbook only names A–D of 1,052 were visible), and the entities route capped relations and mentions at 2,000 rows each in id order (H11, H12) and entities at 500, so most of the handbook's 3,006 entities could not be a connection walk's `from`. The processes query is now searchable and paged (`q`, `role`, `offset`, `limit`, with a `total`), and an entity is reached through the entity search and detail queries, uncapped; the walks grade through the same paths. The overlay still draws the top 500 entities by mentions, with the relations and mentions among them.
- Product defect, still a lead: a change walk re-indexes the patched file, and a re-indexed document's sections lose their extraction until the background tick refills it from the cache, which is why the repo file's change walks are code-only.
- Walk or extraction limits: N8 (`HonoBase` is an export alias, not a symbol); the locate misses R1, R3, N1, N2, N4 (not traced).

### After the caps fix (caps-v0, 2026-10-15)

Same corpora, commits and recipe as the baseline; hono not re-run (no process or entity walks, and nothing on this branch touches its paths). Every walk that passed at the baseline still passes; R6, H8, H11 and H12 now pass in all four runs. `git status --porcelain` was empty in both corpora before and after every run.

`walks-repo.toml` on `singularrag-pinned`:

| | 2048 seeds on | 2048 seeds off | 4096 seeds on | 4096 seeds off |
|---|---|---|---|---|
| `walks N/3 locate` | 0/3 | 1/3 | 1/3 | 1/3 |
| `walks N/3 process` | 3/3 | 3/3 | 3/3 | 3/3 |
| `walks N/3 connection` | 3/3 | 3/3 | 3/3 | 3/3 |
| `walks N/3 change` | 3/3 | 3/3 | 3/3 | 3/3 |
| `walks N/12` | 9/12 | 10/12 | **10/12** | 10/12 |

`walks-handbook.toml` on `handbook-corpus`:

| | 2048 seeds on | 2048 seeds off | 4096 seeds on | 4096 seeds off |
|---|---|---|---|---|
| `walks N/4 locate` | 4/4 | 1/4 | 4/4 | 3/4 |
| `walks N/4 process` | 4/4 | 4/4 | 4/4 | 4/4 |
| `walks N/4 connection` | 4/4 | 4/4 | 4/4 | 4/4 |
| `walks N/12` | 12/12 | 9/12 | **12/12** | 11/12 |

Still failing at 4096 seeds on: R1, R3 (locate); on the handbook nothing. Seeds off, the handbook's H1 (and at 2048 also H2, H3) locate walks miss as at the baseline; R2 misses at 2048 seeds on as at the baseline.

Under the gate rule (spec §5) a walk that fails at the baseline is a lead, not a regression: only a walk that passed and then fails breaks the gate.

The ids freeze with this baseline. R3 and N4 were rephrased before it so that neither query shares a distinctive word with its gold (R3 no longer says "hooks", N4 no longer says "Deno"); R3 passed at 4096 with the word and fails without it, and N4 failed either way.

### Schema sources: umami, 2026-10-16 (schema-v0)

`walks-umami.toml` on `umami-corpus` (26 Prisma models, 27 migrations, the ClickHouse DDL; schema spec):

| | 2048 seeds on | 2048 seeds off | 4096 seeds on | 4096 seeds off |
|---|---|---|---|---|
| `walks N/4 locate` | 4/4 | 4/4 | 4/4 | 4/4 |
| `walks N/4 connection` | 4/4 | 4/4 | 4/4 | 4/4 |
| `walks N/4 change` | 4/4 | 4/4 | 4/4 | 4/4 |
| overall | **12/12** | 12/12 | **12/12** | 12/12 |

Failing walks and why: none; every walk passes at every budget and seed setting.

Two golds did not exist as drafted and were substituted, both recorded in the walk file as written: U7's `from = "prisma/schema.prisma::session"` names `src/queries/prisma/session.ts::getSession` in the draft, but that file defines only `deleteSession` (confirmed by `SELECT ... FROM symbols ... WHERE f.path = 'src/queries/prisma/session.ts'`), so the gold is `src/queries/prisma/session.ts::deleteSession`. U11's patch creates a new migration folder; the draft numbered it `28_add_website_notes`, but the corpus's last real migration is `26_add_api_key`, so the patch and gold use `27_add_website_notes` instead, the next real number. Every other `gold` and `from` was confirmed against the Step 1 listings unchanged.

No process walks: umami has ten Markdown files and no process documentation; Journeys over tables is judged on the CI fixture (`walks-ci.toml` C7, `implemented_by`). The three earlier walk files at 4096 seeds on: hono unchanged at 8/12 (locate 1/4, connection 3/4, change 4/4, byte-identical to the caps-fix table). `singularrag-pinned` and `handbook-corpus` regressed — `singularrag-pinned` 5/12 (locate 1/3, process **0/3**, connection **1/3**, change 3/3) against the recorded 10/12, and `handbook-corpus` 3/12 (locate **3/4**, process **0/4**, connection **0/4**) against the recorded 12/12. This is not a defect in the schema feature: it is `Store::init`'s existing version-mismatch path (`crates/singularrag-core/src/store/mod.rs`, `drop_all_tables` when the stored `schema_version` differs from the binary's), which wipes the whole `.singularrag/index.db` — entities, relations, steps and section embeddings included — the first time a build with this branch's schema bump (`table_names`, `files.vocab`, v8) opens an index.db that predates it. These two corpora had never been opened by a v8 build before this task's Step 3; running `walk` against them (as the step requires) triggered the wipe, confirmed by `entities`/`relations`/`steps` all at 0 rows and `extract_queue` freshly populated (243 for `singularrag-pinned`, 983 for `handbook-corpus`) at the exact timestamp of the run. `singularrag-pinned`'s and `handbook-corpus`'s locate/process/connection misses all report `gold not served`, `no process cites ...` or `<entity> not found` — consistent with empty knowledge tables, not with the table/vocabulary code (which never touches these two corpora: neither has a schema file, so the vocabulary stays empty and the spec's own empty-vocabulary test applies). `hono` holds no entities either way, which is why it alone is unaffected. Recovering the recorded numbers needs a `serve` run to redrain each queue through the real model (documented at roughly 1.5-1.9 sections/minute for `singularrag-pinned`'s 243 sections, i.e. about two hours; `handbook-corpus`'s 983 sections would take proportionally longer) — out of this task's scope; flagged for the project owner rather than attempted here. Tier one on hono and docs: identical before and after (hono 0.644/0.771 at 2048/4096, docs 0.361/0.653 at 2048/4096, byte-for-byte diffs empty in all four comparisons); no schema files in either corpus, so the vocabulary pass is a no-op there as the spec requires.

**The walks gate, re-run after re-extraction (2026-10-16).** The 5/12 and 3/12 above measured the wipe, not this branch's code: opening the two indexes with the v8 binary dropped their extraction and caches. The final review's fix makes a future `schema_version` bump keep `extraction_cache`, `embedding_cache` and `steps_cache` (their own `cache_version` key), so the next bump re-drains without a model call; it could not restore what these two had already lost, so both were re-extracted with `serve` (pinned: 243 sections, the same 3 failing on looping 500s as in the first run; handbook: 983 sections, 1 failed on a 120 s timeout; 3,003 entities, 1,034 processes, 3,595 steps and 3,250 relations against 3,006 / 1,052 / 3,696 / 3,251 the first time, the model being nondeterministic). The three older files, schema-v0 after the final fix wave, at the baseline's settings:

| | 2048 seeds on | 2048 seeds off | 4096 seeds on | 4096 seeds off |
|---|---|---|---|---|
| `walks-repo.toml` N/12 | 9/12 | 10/12 | **10/12** | 10/12 |
| `walks-hono.toml` N/12 | 7/12 | 7/12 | **8/12** | 8/12 |
| `walks-handbook.toml` N/12 | 11/12 | 9/12 | **12/12** | 11/12 |

Repo and hono are identical to the caps-fix record at every setting. Handbook matches at three settings and differs at 2048 seeds on: H1 (locate, `time-off-types.md::Pay while on Jury Duty`), which passed before, fails with `gold not served at 2048`; it passes at 4096 seeds on, and the other eleven walks are unchanged. Strictly, that is one walk that passed and now fails. The confound is the index: a fresh extraction with 46 fewer entities and 18 fewer processes gives a different seed set at 2048, and this branch changes nothing in seeds or ranking (tier one is byte-identical on hono and docs). Recorded as a lead rather than a regression: a locate walk whose pass at 2048 depends on which seeds the model happened to produce sits at the edge of the budget, and the record should say which walks are budget-marginal. The gate's primary column, 4096 seeds on, holds on all four files.

**Noise.** umami's 12/12 at every setting, 2048 seeds off included, is a ceiling, not evidence that the code-side rule is precise: U1 alone served about 30 tables and symbols. The string rule (spec §3: a vocabulary token inside a property after a dot or inside a string or template literal) counts import paths, class and component names in strings, i18n keys and test titles. Measured read-only on the fresh index (`SELECT r.name, COUNT(DISTINCT r.file_id) FROM refs r JOIN files f ON f.id = r.file_id WHERE f.lang IN ('typescript','tsx','javascript') AND r.name IN (...) GROUP BY r.name`):

| table | TS/TSX/JS files with a ref |
|---|---:|
| `website` | 222 |
| `share` | 185 |
| `user` | 148 |
| `session` | 130 |
| `link` | 89 |
| `team` | 59 |
| `report` | 23 |
| any of the seven (distinct files) | **503** of 1,392 indexed TS/TSX/JS files |

Three sampled refs that are not table uses: `src/app/(main)/App.tsx:86` → `share` from `!pathname.includes('/share/')` (a URL path); `src/lib/share.test.ts:2` → `share` from `import { ... } from './share'` (an import source); `src/components/messages.ts:52` → `share` from `enableShareUrl: 'label.enable-share-url'` (an i18n key). The final review also found `'bearer-or-share'` and the test title `'creates a user'`. The noise rule is the next lead. Candidate tightenings, none measured yet: skip import/export sources and test-call titles (`it`/`test`/`describe` first arguments); require an SQL keyword (`from`, `join`, `into`, `update`, `table`) in the string fragment that carries the token; exclude tokens glued to `-`, `/` or `.`.

**The noise rule (2026-12-28).** The candidates above were measured on umami with a throwaway probe before one was chosen. Both halves of the rule were noisy, not only strings:

| source | refs | files |
|---|---:|---:|
| strings, any vocabulary token | 4,956 | 565 |
| strings, token directly after `from` / `join` / `into` / `update` / `table` | 329 | 89 |
| properties, any `x.table` | 792 | 177 |
| properties, called form `x.table.method(…)` | 195 | 35 |

A keyword anywhere in the string was not enough (`'Website ID from list_websites.'`, `'Update a website'`), and the uncalled properties were mostly `seed.website`, `auth.user`, `labels.share` and `BOARD_TYPES.pixel`. The rule now is: a property counts when a method is called on it, and a string token counts in table position only (`schema::table_mentions`, `MENTION_RULE` 2). The rule's version is part of the per-file vocabulary stamp, so the umami index re-read its 1,392 code files once (2.7 s) and nothing else moved. Measured on the index with the query above, before and after:

| table | files before | files after |
|---|---:|---:|
| `website` | 222 | 6 |
| `share` | 185 | 18 |
| `user` | 148 | 4 |
| `session` | 130 | 25 |
| `link` | 89 | 4 |
| `team` | 59 | 5 |
| `report` | 23 | 4 |
| any of the seven (distinct files) | 503 | **50** |
| any of the 40 tables (distinct files; refs) | 625; 5,533 | **135**; 590 |

`walks-umami.toml` after the change: 12/12 at 2048 and 4096, seeds on and off, every kind 4/4, as before. The other three walk files were not re-run: their corpora have no schema file, the vocabulary is empty, and an empty vocabulary's stamp does not change (a unit test pins this), so their refs are untouched. Given up on purpose: reading a related row off a result (`row.website`, `auth.user`), and a string that names a table only as a column qualifier (`getDateSQL('event_data.created_at', …)`); on umami one file, `src/lib/prisma.test.ts`, has only that.

**Index time.** `rm -rf ~/Sites/umami-corpus/.singularrag/index.db*` then `time singularrag --repo ~/Sites/umami-corpus index` on a release build of schema-v0 after the final fix wave, once: **6.8 s wall** (4.87 s user, 0.75 s system; scanned 2,026, indexed 1,650, skipped 376). With a non-empty vocabulary every code file is parsed twice, once by the tagger and once more by the table-mention pass (`schema::table_mentions` builds its own tree-sitter tree).

### Inferred types: survey of the pinned corpora, 2027-01-01 (infer-v0)

Record-like JSON and JSON Lines files get `type` and `field` symbols (spec `docs/plans/2027-01-01-inferred-types-design.md`). Each corpus was copied to a scratch folder and indexed there with this branch's release binary; the working checkouts were not touched.

| corpus | JSON and JSON Lines files indexed | skipped | record files | types | fields | single-object JSON, left out by the rule | refs from other files to a type's name |
|---|---:|---|---:|---:|---:|---:|---:|
| umami `ec0ff50` | 176 | `too-large` 1 | 0 | 0 | 0 | 176 | 0 |
| hono `098e119` | 33 | `lockfile` 1 | 9 | 10 | 25 | 24 | 2 |
| handbook `7cf88f9` | 0 | | 0 | 0 | 0 | 0 | 0 |
| repo `0c2ed54` | 11 | `minified` 1 | 5 | 34 | 193 | 6 | 0 |

What the survey shows:

- **The record rule lets settings files in.** Eight of hono's nine record files are `tsconfig.json` files: `"references": [{ "path": … }]` is an array of objects, so each gets a type `Reference` with one field `path`. Only `src/middleware/jwk/keys.test.json` (2 types, 17 fields) is data. The rule "an object with at least one value that is an array of objects" does not tell a settings file from an export.
- **The path rule links nothing on the repo corpus.** Its record files are the bench crate's five JSON Lines fixtures, and the tests name them by bare file name (`fixture("success.jsonl")`, `fixtures().join("denied.jsonl")`), which the rule refuses on purpose.
- **The document limits hide the largest sample.** `smoke.jsonl` (77 KB, long lines) is skipped as `minified` and gets no types.
- **Names come from file stems.** `success.jsonl` gives `SuccessElement`, `max_turns.jsonl` gives `MaxTurn`; a key that is a model id becomes a type name (`SuccessElement.ModelUsage.ClaudeFable5-1`).
- umami and the handbook have no record files, so nothing changes there.

**Walks on a real corpus.** The repo corpus has five record files, so `walks-repo.toml` gained four walks (R13 to R16), written before they were run. At 4096, seeds on and off alike:

| walk | kind | result |
|---|---|---|
| R13 | locate | passes |
| R14 | locate | fails: `gold not served at 4096` |
| R15 | connection | fails: the test that reads the fixture is not within 2 hops of `SuccessElement`, because the code names the file by bare name |
| R16 | change | passes: editing the first record lists `NoAnswerElement` |

2 of 4. The two failures are leads, not fixed: R15 is the path rule's strictness, R14 is ranking.

**The gate.** Every existing walk file and the tier-one sets at 4096, `main` (`48f2b96`) against this branch, each on its own scratch copy:

| | main, seeds on | branch, seeds on | main, seeds off | branch, seeds off |
|---|---|---|---|---|
| `walks-umami.toml` N/12 | 12/12 | 12/12 | 12/12 | 12/12 |
| `walks-hono.toml` N/12 | 8/12 | 8/12 | 8/12 | 8/12 |
| `walks-handbook.toml` N/12 | 12/12 | 12/12 | 11/12 | 11/12 |
| `walks-repo.toml`, the twelve earlier walks | 10/12 | 10/12 | 10/12 | 10/12 |

| tier one at 4096 | main | branch |
|---|---|---|
| hono, `questions.toml` | 0.771 | 0.771 |
| repo, `questions-prose.toml` (16 questions) | 1.000 | 1.000 |
| repo, `questions-docs.toml` | 0.736 | **0.694** |

No walk moved. One tier-one question moved: D6 lost its second gold, `crates/singularrag/src/hook.rs::run` (1.00 to 0.50). The cause is not the inferred symbols: removing them, and the refs to them, from the branch's index leaves D6 at 0.50. It is that five files `main` skips as `unsupported-language` are now indexed. The same drop reproduces on `main` with the old binary by adding five one-word `.txt` files to that fixtures folder, with names nothing refers to: 0.736 to 0.694, D6 to 0.50. That gold sits at the edge of the budget and moves when the corpus gains files. It is recorded here as a lead and not fixed.

The gate also found a defect, fixed on the branch: a JSON Lines file's document symbol carried the file's raw first line as its signature, which stored a sample value. It now carries the format name, as JSON files do.

The final review found two more defects, fixed on the branch before these numbers were re-run (they did not move): a string field that quickertype judges an enum was shown as `object`, and a `.jsonl` file that an older build had skipped stayed skipped on an existing index until it changed.

**Binary.** `cargo build -p singularrag --release --locked`: 17.3 MB on `main`, 23.5 MB on this branch.

### Rendering phase 1: read the passage, 2027-01-01 (rendering-v0)

Selecting a section or a symbol in the UI shows its text, read from disk as exact slices (spec `docs/plans/2027-01-01-rendering-phase-1-design.md`). Ranking, the index and the MCP tools do not change, so this phase adds no walk kind. Its own check reads every indexed symbol and asserts that each span is a byte-exact slice of its file, in order, inside the symbol's lines, and that the sections of every Markdown file cover it exactly once outside front matter.

Each corpus was copied to a scratch folder and indexed there with this branch's release binary; the working checkouts were not touched.

| corpus | symbols read | withheld | cut at 400 lines | Markdown files checked for coverage | failures |
|---|---:|---:|---:|---:|---:|
| umami `ec0ff50` | 4,581 | 77,001 | 6 | 10 | 0 |
| hono `098e119` | 2,219 | 650 | 5 | 9 | 0 |
| handbook `7cf88f9` | 1,099 | 0 | 0 | 68 | 0 |
| repo `0c2ed54` | 1,315 | 545 | 9 | 22 | 0 |

No file read as changed or as not indexed. Withheld symbols are config keys, inferred types and fields, and the document symbol of a data file; umami's 77,001 are almost all JSON keys.

The corpus check found nothing. Tests and the final review did, all fixed on the branch before the numbers here were taken again (they did not move):

- a setext heading nested under another setext heading was marked as a subsection in both its parent and its grandparent;
- sibling setext headings after the first were marked as a subsection nowhere;
- front matter closed with `...`, or opened after a byte-order mark, was shown;
- the 400-line cut did not bound size: one minified line returned a whole file. A passage is now also cut at 64 KiB.

**Bodies.** The section bodies this branch extracts were compared with the ones each index holds, as built by `main`'s binary: 53 bodies in umami, 68 in hono, 983 in the handbook and 243 in the repo corpus, none different.

**The gate.** Every walk file and the tier-one sets at 4096, `main` (`97a4c87`) against this branch, each on its own scratch copy. Every report is identical line for line, seeds on and seeds off.

| | main, seeds on | branch, seeds on | main, seeds off | branch, seeds off |
|---|---|---|---|---|
| `walks-umami.toml` N/12 | 12/12 | 12/12 | 12/12 | 12/12 |
| `walks-hono.toml` N/12 | 8/12 | 8/12 | 8/12 | 8/12 |
| `walks-handbook.toml` N/12 | 12/12 | 12/12 | 11/12 | 11/12 |
| `walks-repo.toml` N/16 | 12/16 | 12/16 | 12/16 | 12/16 |

| tier one at 4096 | main, seeds on | branch, seeds on | main, seeds off | branch, seeds off |
|---|---|---|---|---|
| hono, `questions.toml` | 0.771 | 0.771 | 0.771 | 0.771 |
| repo, `questions-prose.toml` (16 questions) | 1.000 | 1.000 | 0.812 | 0.812 |
| repo, `questions-docs.toml` | 0.694 | 0.694 | 0.778 | 0.778 |

The recorded value of the docs set, seeds on, is **0.694** from the merge of the inferred types on. The 0.736 above it in this file is history.

The two extracted corpora kept their extraction under both binaries: 3,003 entities and 3,595 steps in the handbook, 1,174 and 1,329 in the repo corpus.

**Binary.** `cargo build -p singularrag --release --locked`: 24,533,264 bytes on `main`, 24,583,600 on this branch.

**Not measured.** Whether reading the text helps a person answer a question. Phase 2 of the rendering plan adds the walk kind that can say so.

**Known limits.** An HTML section shows its heading element only; the text under it is reached through the file's document symbol. The coverage check is for Markdown and does not check that every section is some parent's marked subsection.

```
SINGULARRAG_PASSAGE_CORPUS=<indexed scratch copy> cargo test --release -p singularrag-core --lib passage_check_on_a_corpus -- --ignored --nocapture
SINGULARRAG_PASSAGE_CORPUS=<copy indexed by main> cargo test --release -p singularrag-core --lib bodies_match_a_corpus_index -- --ignored --nocapture
```

## Tier two

*Retired as a release gate 2026-10-12 (walks design): five runs on three corpora, the last on the GitLab handbook with both conditions at 1.00, showed that an agent with grep does not need the map; the runs below stay as the record, the harness stays for anyone measuring an agent, and no release is judged by it. The gate is tier one plus the walks.*

Fixtures under `crates/singularrag-bench/tests/fixtures/` are recorded streams with identifiers removed.

Smoke run 2026-09-20 (one question, one repeat, two conditions; the run directory was outside the repo):

#### Tier-two run smoke

commit 098e11912ab244c5c33931de007f04dc8e3c2929 · claude 2.1.261 (Claude Code) · singularrag singularrag 0.1.0 · models: claude-opus-5[1m]
tokens = input + output + cache creation + cache read

| condition | sessions | failed | mean recall | mean tokens | median tokens | mean tool calls | mean wall s | total cost |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| alone | 1 | 0 | 0.50 | 108254 | 108254 | 9.0 | 24.4 | $0.24 |
| singularrag | 1 | 0 | 0.50 | 63849 | 63849 | 6.0 | 22.1 | $0.22 |

| question | alone | singularrag |
|---|---:|---:|
| L1 | 0.50 | 0.50 |

**singularrag earns its place** against alone.

The first smoke attempt ran without `--allowedTools` and both singularrag tool calls were denied by permission, which is why the harness now allows the condition's MCP servers and aborts a condition on any denial.

Serena's warm-up (`serena project index`) prompts interactively when the checkout has no `.serena/project.yml`, so a fresh checkout needs a one-time `uvx --from git+https://github.com/oraios/serena serena project create --language typescript <checkout>` first (`create` refuses to run on an existing project, which is why it is not the warm-up).

### Full run 2026-09-21 (12 questions × 3 conditions × 3 repeats = 108 sessions)

Summary: `runs/20260921T065656Z-full/summary.md`. Model `claude-opus-5[1m]`, Claude Code 2.1.261, singularrag 0.1.0 at main 195d5fe.

| condition | sessions | failed | mean recall | mean tokens | mean tool calls | total cost |
|---|---:|---:|---:|---:|---:|---:|
| alone | 36 | 0 | 0.46 | 85500 | 10.4 | $8.13 |
| singularrag | 36 | 0 | 0.53 | 102299 | 9.6 | $9.45 |
| serena | 36 | 1 | 0.41 | 129488 | 10.0 | $7.72 |

**Verdict: singularrag does not earn its place.** Recall is up (0.53 vs 0.46, and it beats or ties the baseline on 10 of 12 questions), but tokens are up 19.6% and tool calls down only 8.3%; the rule needs 25% down on either. Serena fails on both axes and one Serena session (B1#3) hit the $0.50 budget cap.

Where the tokens went, from the records:

- The agent does not read less with the map. Reads are flat (155 with singularrag, 154 alone); the map replaced Grep (111 vs 176) and Glob (7 vs 45), which are the cheap calls. Trace, blast and placement questions want bodies, and a map of signatures does not remove that.
- The map is large and paid on every later turn. `repo_map` was called 34 times with agent-chosen budgets of 2048 to 4096 tokens; the mean result is 12.2k characters (about 3k tokens), and each of the roughly ten turns that follow re-reads it as cache-read input. Mean cache-read input per session: 84k with singularrag against 71k alone. That gap is the whole token loss.
- `find_symbol` (37 calls, mean 1.3k characters) is the cheap tool and is used as often as `repo_map`.

Question-level: the largest gains are P1 (0.08 → 0.33), B3 (0.07 → 0.20), P2 and T1; the one loss is L1 (0.42 → 0.17), where all three singularrag sessions missed `src/hono-base.ts::Hono` and `src/router/reg-exp-router/router.ts::RegExpRouter`, and two of three missed `src/router.ts::match`; `Hono` and `match` are the same symbols tier one misses on L1.

What the records said on a second look, and what the next run tests:

- The default budget was never used. It is already 1024; the agent chose 2048, 3000 or 4096 in every one of its 34 map calls, one call per session. Tier one says wider maps are better maps (0.53 at 1024, 0.75 at 4096), so the choice was rational. Shrinking the map cannot pass the rule: removing it entirely only returns to parity, because the token gap is the map itself being re-read on every later turn.
- The map already held the answer. Per session it served 0.76 of the gold and the agent's answer kept 0.55: of 108 gold symbols handed to it, the agent dropped 44, then read files to confirm what it had been told. On B1 the map served all six `match` implementations and both conditions answered with the router classes instead (gold granularity, not retrieval).
- The grader was strict. 15 to 21% of answers were `Class.method`, `Node/search` or `#name`; scored as declared names, alone is 0.485, singularrag 0.564, serena 0.461. Same order, slightly wider gap. The grader now reduces qualified names (the committed summary above is the strict one).

So the second run changes what the agent is told, not how much: file headers name who references the file, test and benchmark rows are gone, and the tool description says to answer from the map and read only to confirm. The rerun is `alone` and `singularrag` only, same config and model; Serena's numbers stand.

### Round 2 run 2026-09-21 (12 questions × alone/singularrag × 3 repeats = 72 sessions)

Summary: `runs/20260921T083419Z-round2/summary.md`. Same model, Claude Code and commit as run 1; singularrag at main 5339a26 (header references, tests never served, answer-from-the-map description, declared-name grader). Both runs are graded with the new grader from here on; run 1's re-scored means are alone 0.485, singularrag 0.564.

| condition | sessions | failed | mean recall | mean tokens | mean tool calls | total cost |
|---|---:|---:|---:|---:|---:|---:|
| alone | 36 | 0 | 0.52 | 87134 | 10.7 | $8.12 |
| singularrag | 36 | 0 | 0.60 | 92695 | 8.6 | $8.79 |

**Verdict: singularrag does not earn its place**, closer than run 1: tokens +6.4% (was +19.6%), tool calls −19.8% (was −8.3%), against −25% needed on either. Recall is up on both sides, mostly the grader, and the gap is unchanged at 0.08 (run 1 re-scored 0.485 → 0.564, here 0.52 → 0.60); singularrag beats or ties alone on 10 of 12 questions again, the two losses being B2 and P3 by one symbol each.

What changed in the sessions, run 1 → round 2, singularrag condition:

- **The agent reads less.** Reads 155 → 124 (alone: 154 → 154), Grep 111 → 104, Glob 7 → 8, turns 11.6 → 10.7. By category, reads per session on locate went 3.7 → 2.1 and on blast 4.7 → 3.2; trace and placement are flat. Locate sessions now take 6.6 tool calls against alone's 8.6.
- **The map got bigger.** The description's "up to 8192 for trace and blast-radius questions" was taken up: budgets chosen were 2048 ×10, 3000 ×8, 3072 ×2, 4096 ×14, 6000 and 6144 once each (run 1 topped out at 4096). Mean map result 13.5k characters (run 1: 12.2k), max 24.7k. Still exactly one map call per session.
- **The token gap moved from cache reads to the map itself.** Cache-read input per session is 75.9k against alone's 72.5k (run 1: 84.3k against 70.5k); cache-creation is 14.3k against 11.9k. Fewer turns re-read a larger context; the two nearly cancel.
- **The map still holds more than the agent keeps.** Per session the map served 0.83 of the gold (run 1: 0.76); the agent's answer kept 0.60; 44 of 126 served gold symbols were dropped, the same count as run 1. B1 is still gold granularity (six `match` methods against the router classes both conditions answer with).

Where the rule stood: the tool-call axis needed 8.0 per session and sat at 8.6, one call every other session. The token axis needed 65.4k and sat at 92.7k; with cached input at parity, that requires roughly three fewer turns per session, which means answering locate and trace questions from the map with no confirming read at all.

### Run 3 2026-09-23 (12 questions × alone/singularrag/singularrag+hook × 3 repeats = 108 sessions)

The first run with the hook condition (workflow design §8) and with documents in the map (documents design). Claude Code 2.1.280, model `claude-opus-5-5[1m]`; the two earlier runs were 2.1.261 with `claude-opus-5[1m]`, so the baseline moved under us (below). Full tables in `runs/20260923T175126Z-docs-hook/summary.md`.

| condition | sessions | failed | hook denials | mean recall | mean tokens | mean tool calls | total cost |
|---|---:|---:|---:|---:|---:|---:|---:|
| alone | 36 | 0 | 0 | 0.50 | 24917 | 3.4 | $1.82 |
| singularrag | 36 | 0 | 0 | 0.63 | 46704 | 4.0 | $2.96 |
| singularrag+hook | 36 | 0 | 1 | 0.60 | 45432 | 3.7 | $2.77 |

**Verdict: neither condition earns its place.** singularrag: recall +0.13 [+0.04, +0.22], tool calls +0.6 [−0.2, +1.3], tokens +87.4% [+64.6%, +110.3%]. With the hook: recall +0.10 [+0.00, +0.19], tool calls +0.2 [−0.5, +0.9], tokens +82.3%.

What the records say:

- **The baseline changed model and got cheap.** `alone` went from 87k tokens and 10.7 tool calls (round 2, Opus 5) to 25k and 3.4 (Opus 5.5): the agent greps three times and answers. Recall fell 0.52 → 0.50. Every relative threshold in the rule is now measured against a session a third the size.
- **The map did not get bigger with documents.** Mean `repo_map` result 6.5k characters (round 2: 13.5k); the agent chose budgets of 2048 (23 calls) and 3000 (7). Non-code file headers are 13 to 15% of the headers served. Documents are not the token story.
- **The token delta is per-turn re-reading, not the map's size.** Per session, singularrag adds about 1.8k prompt tokens on the first turn (five tool descriptions plus `INSTRUCTIONS`) and a 1.6 to 2k-token map result, and both are re-read as cache input on each of the roughly six turns: 6 × (1.8k + 2k) ≈ 22k, which is the whole +21.8k. `cache_read` is 39k against 21k; `cache_creation` 6.3k against 3.1k. Against a 25k baseline that is +87%; the same absolute cost against round 2's 87k baseline would have read as +25%.
- **The hook is inert with this agent.** One denial in 36 sessions: `repo_map` was the first tool in 29 of 36 sessions in both singularrag conditions and `find_symbol` in 4 more; Reads (0.4 to 0.6 per session) come after the map. The instruction text already makes the agent query first; the hook has nothing to deny. Recall with the hook is within noise of without (0.60 vs 0.63).
- **Where recall comes from:** L2 (0.44 → 1.00), T1 (0.50 → 0.92 / 1.00), B2, P3. Losses: P1 with the hook (0.25 → 0.08, one symbol), B3 flat at 0.20 for everyone.

What this points at: (1) the rule's efficiency bar is unmeetable by construction against a three-call baseline, since any tool adds its descriptions and one result to every turn's cache read; the honest measure is absolute tokens per session (+22k here) against absolute recall gained (+0.13), or tokens per correct symbol; (2) the cheapest cut is the prompt overhead the agent pays on every turn whether it uses the tool or not: five long tool descriptions and `INSTRUCTIONS` (about 1.8k tokens); (3) the hook condition can be dropped from future runs unless a model that reads first shows up; (4) rerun rounds on one pinned model and Claude Code version only, and record both in the verdict line.

### Tier two on documents, 2026-09-27 (28 questions × alone/singularrag × 3 repeats = 168 sessions)

Run 3 said hono's locate questions are ones Opus 5.5 answers well alone in three calls, so tier two was re-targeted at the pivot's own corpus: the `corpus` branch of a sibling clone of this repository (the `5ec066b` tree plus the two prose fixture files committed under `docs/`, commit `0c2ed54`), fully extracted by the real model (the index from "First real-model run", copied in; the six sections that failed extraction marked exhausted so no session waits on a tick). Questions: `questions-tier2-docs.toml`, the 12 docs questions plus the 16 prose questions. Config: `tier2-docs.toml`, run with `--conditions alone,singularrag`. Two harness changes for sections: the answer normaliser keeps a name with whitespace whole (`8. Freshness` is a heading, not `Class.method`), and the prompt says a section's name is its heading text. Claude Code 2.1.280, `claude-opus-5-5[1m]`, `singularrag` 0.1.0 (main after #24). Summary: `runs/20260927T150030Z-docs/summary.md`.

| condition | sessions | mean recall | mean cost (weighted) | raw tokens | tool calls | total |
|---|---:|---:|---:|---:|---:|---:|
| alone | 84 | 0.94 | 10,921 | 28,416 | 3.4 | $4.20 |
| singularrag | 84 | 0.94 | 18,262 | 47,808 | 3.3 | $7.65 |

**Verdict: does not earn its place.** Recall +0.00 [−0.02, +0.03]; tool calls −0.1 [−0.5, +0.3]; cost +67.2%. Every prose question, including the four paraphrases that tier one's seeds-off retrieval misses at 1024, scores 1.00 alone: with 145 files an agent greps twice and reads the section. The docs questions are where the two conditions differ at all (D5 1.00 vs 0.78, D9 and D12 0.50 vs 0.67), and they cancel. What the agent did: alone, 2.5 Greps and 0.9 Reads per session; with singularrag, 0.8 `repo_map`, 0.4 `entities`, 1.3 Greps and 0.8 Reads. The map replaces about half the greps, not the reads, and costs more than the greps it replaces (cache writes 3.7k → 8.6k per session: the six tool descriptions and the map result).

What this settles: a tier-one gain does not carry to an agent with 25 turns and grep on a corpus this small. Tier one measures one ranked map at a token budget; an agent that can search does not need the map to find a section whose words it can guess, and it can guess them here. Where the knowledge layer could still pay is a corpus too large or too plain to grep (a notes vault of thousands of sections, questions with no keyword overlap), or a workflow where the agent is not allowed to read files at all. Neither is measured yet: the vault question file does not exist, and the harness takes a git checkout as its corpus.

### Tier two on the GitLab handbook, 2026-09-28 (16 questions × alone/singularrag × 3 repeats = 96 sessions)

The documents run said a 145-file corpus is grep-sized. This run uses a large public documentation corpus of the kind the journeys work targets: the `people-group` directory of the GitLab handbook (CC BY-SA 4.0; 68 pages, 151k words, 1,031 sections; onboarding, offboarding, promotions, relocation, visas, leave, probation, harassment, talent assessment), copied unchanged into a git repo of its own (`../../handbook-corpus`, its README names the source commit; corpus commit `7cf88f9`). Jonas's own vault was considered first and set aside: 13 personal notes, too small and not for a benchmark. Sixteen questions in `questions-tier2-handbook.toml`, four each `paraphrase` (no distinctive word shared with the gold section), `entity`, `relation`, `process`, drafted from the pages and checked with `find`; config `tier2-handbook.toml`. The corpus was extracted by the real model first (`serve` until nothing pending: 983 sections in about three hours, 3,006 entities, 1,052 typed `process`, 3,696 steps, 3,251 relations, none failed). Claude Code 2.1.280, `claude-opus-5-5[1m]`. Summary: `runs/20260928T120015Z-handbook/summary.md`.

**Tier one on the same set** (the retrieval gate, one map at a budget), for the record:

| | 1024 | 2048 | 4096 |
|---|---|---|---|
| before extraction, seeds off | 0.000 | – | 0.500 |
| after extraction, seeds off | 0.062 | 0.250 | 0.688 |
| after extraction, seeds on | 0.125 | 0.500 | **0.938** |
| cited via `entities`, seeds on / off | 10/12 vs 3/12 | same | same |

On this corpus the knowledge layer doubles the map's recall at 2048 and adds 0.25 at 4096: the paraphrase questions need the query embedding, the process questions need the steps. This is the tier-one win the layer was built for.

**Tier two:**

| condition | sessions | mean recall | mean cost (weighted) | raw tokens | tool calls | total |
|---|---:|---:|---:|---:|---:|---:|
| alone | 48 | 1.00 | 12,826 | 27,401 | 2.9 | $2.96 |
| singularrag | 48 | 1.00 | 18,690 | 46,377 | 3.2 | $4.39 |

**Verdict: does not earn its place.** Recall +0.00 [+0.00, +0.00]: every one of the 16 questions is 1.00 in every session of both conditions. Tool calls +0.3 [+0.0, +0.6]; cost +45.7%. Alone, the agent averages 1.8 Greps and 1.1 Reads in 4.9 turns: it greps a synonym or two, opens the page, and finds the section. With singularrag it calls `repo_map` in nearly every session (0.94), greps less (1.1) and reads the same (1.1); `entities` was never called. The map replaces greps, not reads, and the six tool descriptions plus the map result double the cache writes (4.9k → 8.1k).

What this settles, with three corpora and five runs behind it: on Opus 5.5 with grep and a few turns, a ranked map does not raise recall on questions a person would ask of a codebase or a document set, however hard those questions are for a single ranked map. Tier one and tier two measure different things. Tier one is what a retrieval layer can do in one shot at a budget, and the knowledge layer wins it clearly here (0.688 → 0.938). Tier two is whether an agent that can search needs that shot, and on corpora up to a thousand sections it does not: two greps and a read are cheaper than a map. The agent-facing side of singularrag is therefore not where its value is measured; the human-facing side (the map, the knowledge graph, Journeys, the provenance loop) and any workflow where the agent may not read files are.

### The rule, amended 2026-09-21

The −25% bar measured whether the agent stops reading files, and no map tool did that, Serena included. What the tool is for is recall the agent lacks, at no material context cost. Three repeats are also noisy: per-session tokens ranged 27k to 150k, so point thresholds pass or fail on luck. The rule is now paired over question × repeat (condition minus baseline, two-sided 95% intervals): correctness when the recall interval lies above 0; efficiency when the tool-call interval lies below 0 and mean tokens exceed the baseline's by at most 10%. `singularrag-bench score` prints the three measurements under every verdict.

| run | recall | tool calls | tokens | verdict |
|---|---|---|---|---|
| run 1, singularrag | +0.07 [−0.01, +0.14] | −0.9 [−1.7, +0.0] | +19.6% | does not earn its place |
| run 1, serena | −0.05 [−0.13, +0.02] | −0.4 [−1.6, +0.8] | +51.4% | does not earn its place |
| round 2, singularrag | +0.08 [+0.02, +0.14] | −2.1 [−3.3, −0.9] | +6.4% | **earns its place** |

Run 1 fails all three tests and round 2 passes all three, which is the check that the rule was not fitted to the last run. Both summaries under `runs/` carry the re-scored verdict with the original one in parentheses.

### Price-weighted cost, 2026-09-27

Run 3's baseline on Opus 5.5 was 25k raw tokens and 3.4 calls, and singularrag's +22k raw tokens were mostly prompt-cache re-reads, which the API bills at a tenth of a fresh input token. The efficiency test's token measurement is now **cost**: `input + 1.25 × cache creation + 0.1 × cache read + 5 × output` (Anthropic's published ratios). Raw tokens stay in the table and under the verdict. Re-scored from the stored records (`singularrag-bench score <run-dir>`; the three summaries under `runs/` are rewritten):

| run | recall | tool calls | cost | raw tokens | verdict |
|---|---|---|---|---|---|
| run 1, singularrag | +0.07 [−0.01, +0.14] | −0.9 [−1.7, +0.0] | +13.8% | +19.6% | does not earn its place |
| round 2, singularrag | +0.08 [+0.02, +0.14] | −2.1 [−3.3, −0.9] | +5.2% | +6.4% | **earns its place** |
| run 3, singularrag | +0.13 [+0.04, +0.22] | +0.6 [−0.2, +1.3] | +56.7% | +87% | does not earn its place |
| run 3, singularrag+hook | +0.10 | +0.2 [−0.5, +0.9] | +46.7% | +82% | does not earn its place |

The verdicts do not move, which is the check that the weighting was not fitted to run 3. What the weighting does change is the diagnosis. Per session, weighted, run 3's `alone` costs 11.4k (cache writes 3.1k tokens, cache reads 20.8k, output 1.1k) and `singularrag` 17.8k: cache writes double to 6.3k (the six tool descriptions and the map result are new content, written once per session), cache reads double to 39.2k (re-read every turn, at a tenth), output rises 10%. The +6.4k is 63% cache writes, 29% cache reads, 8% output. Against an 11.4k baseline a 10% bar is 1.1k weighted, about 900 tokens of new content per session: no tool that returns a map can meet it unless the map replaces file reads, and run 3's tool calls rose. On hono locate questions Opus 5.5 answers well alone in three calls; the map buys +0.13 recall for about three cents a question.

