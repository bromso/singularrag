---
type: Component
title: Walks
description: Runs scripted questions against the data paths the UI renders and reports, per walk, whether the gold answer is reachable.
status: draft
resource: crates/singularrag/src/walk.rs
tags: [walks]
sources:
  - resource: crates/singularrag-core/src/walks.rs
    title: The walk file and its validation
  - resource: crates/singularrag/src/serve/queries.rs
    title: The process and entity queries the graders read
  - resource: crates/singularrag-core/src/blast.rs
    title: The blast radius a symbol connection walk grades
  - resource: crates/singularrag-core/src/changed.rs
    title: The changed list a change walk grades
  - resource: docs/superpowers/specs/2026-10-12-singularrag-walks-design.md
    title: Walks design and the gate rule
  - resource: eval/README.md#walks
    title: Corpora, pins and recorded results
---
A walk is one question a person brings, the path the UI offers for it, and a deterministic check that the path ends at a gold section or symbol, written `path::name`. `singularrag walk` runs a TOML file of walks over one corpus and reports each as pass or fail.

A pass means the data behind the view holds the answer. No browser is involved, and no model grades anything.

## Responsibility

Parse and validate a walk file, run each walk through the engine or the same queries the `serve` routes use, grade it, and render the report.

## Interface

`singularrag --repo <corpus> walk --questions <file>`, with `--budget <N>`, `--json`, `--no-models` and `--extraction <json>`. The command refreshes the index before the first walk, loads the extraction file if one is given, and records locate retrievals under the session `walk`. It exits 0 when walks fail: the result is in the report.

A walk file has an optional `budget` and a list of `[[walk]]` entries. Each has an `id`, a `kind` and a non-empty `gold` list of `path::name` keys. `locate` and `process` require `query`, `connection` requires `from`, `change` requires `patch`. `budget` belongs to locate, `role`, `step_text` and `implemented_by` to process, `from` and `hops` to connection, `patch` to change. A duplicate id or a field on the wrong kind rejects the file.

| kind | path | passes when |
|---|---|---|
| `locate` | `repo_map` with the query at a budget | any gold key is among the served items |
| `process` | every process, paged through the processes query | a process whose steps sit in a gold section also satisfies the optional fields |
| `connection` from an entity | entity search, then entity details | any gold section is among the mentions of the entities within `hops` |
| `connection` from a `path::name` symbol | the symbol's blast radius | any gold key's file is the start's file or lies within `hops` |
| `change` | apply the patch, index, read the changed list | every gold key is in the list |

A process walk's `query` is not used by the grader. Among the processes that cite a gold section, one must have a step with the `role` (trimmed, ignoring case), a step containing `step_text` (ignoring case) and a step linked to the `implemented_by` key, for whichever of the three the walk names; different steps can satisfy them. Hazard: a pass therefore does not show that one step has the role, the text and the link together, nor that the `query` would lead a person to the process.

An entity start matches by normalised name alone. Hop 1 reads the start's mentions and its relations, hop 2 the mentions and relations of the entities at the other end, up to `hops`, which defaults to 2. A symbol start is graded by file, not by symbol name, and `hops` is capped at `MAX_DEPTH` (3). Hazard: a symbol start passes when any file of a gold key is reached, even if the gold symbol itself has no connection to the start.

A locate walk's budget is the walk's own `budget`, else `--budget`, else the file's `budget`, else 1024, clamped to the map's limits.

A change walk fails with a stated reason, without running, when the walk file lies inside the corpus, the corpus is not a git toplevel, the checkout is dirty, or the patch is missing or does not apply. Otherwise it applies the patch, indexes, grades the changed list against `HEAD`, and reverts every path `git status --porcelain -z` reports, `.singularrag/` aside: untracked paths with `git clean -fd`, the rest with `git checkout`. It then indexes again.

The report is one row per walk (`id`, `kind`, `pass`, then what was reached on a pass or the reason on a failure), a `walks N/M <kind>` footer for each kind present, and a `walks N/M` total. `--json` prints the results with both `reached` and `reason`.

## Depends on

- The engine's `repo_map`, `refresh` and extraction loader.
- `processes_page`, `entities_search` and `entity_detail` in the `serve` queries.
- `blast_radius` and `changed` in the core.
- `git` on the path, for change walks.

## Invariants

- A walk grades what the view receives, caps included: 30 steps a process, 3 code links a step, `MAX_FILES` (200) files of blast radius and `MAX_CHANGED` (50) changed symbols. Hazard: a process walk fails when its answer is stored but lies past the 30th step or the third link, which reads like a missing extraction.
- `--no-models` changes locate walks only. Process, connection and change walks make no model call, and no walk triggers extraction.
- A change walk never grades over a dirty tree: a revert that leaves a path behind aborts the run with an error.
- Change walks run on a pinned clone, never on a working repository. The command enforces a clean toplevel, not which checkout it is.
- A key the walk file format does not know is ignored without an error. A misspelled `step_text` or `implemented_by` therefore weakens its walk silently.
- Ids are never edited, only added.
- The gate per release: no walk that passed still fails. Tier one holds its recorded values within 0.02, and new work ships with walks of its own on a fixture and a real corpus.

The four corpus walk files, twelve walks each, run against hono at `098e119`, singularrag-pinned at `0c2ed54`, handbook-corpus at `7cf88f9` and umami at `ec0ff50`, checked out outside this repository. `eval/walks-ci.toml` runs over generated fixtures in `cargo test`.

## Related

- [Run the walks](../runbooks/run-the-walks.md): the commands and what they print
- [CLI](../interfaces/cli.md): the flags of `walk`
- [Pin a corpus](../runbooks/pin-a-corpus.md): a checkout to walk
- [The person is the user](../decisions/the-person-is-the-user.md): why walks are the gate
- [Map](map.md): what a locate walk reads
- [Journeys](journeys.md): what a process walk reads
- [HTTP API](../interfaces/http-api.md): the queries shared with the UI
- [Hop](../terms/hop.md): the bound of a connection walk
- [Budget](../terms/budget.md): the bound of a locate walk
