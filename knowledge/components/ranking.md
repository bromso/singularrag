---
type: Component
title: Ranking
description: Scores symbols by personalised PageRank over the file graph, seeded by the query, the configuration and the knowledge layer.
status: draft
resource: crates/singularrag-core/src/rank.rs
sources:
  - resource: crates/singularrag-core/src/graph.rs
    title: The file graph and its edge weights
  - resource: crates/singularrag-core/src/tokens.rs
    title: Query terms and identifier splitting
  - resource: crates/singularrag-core/src/knowledge.rs
    title: Builds the Seeds that ranking reads
  - resource: crates/singularrag-core/src/engine.rs
    title: Calls ranking for repo_map and records the reasons
---
Ranking orders the symbols of the index for one query. PageRank runs over files, each file's rank is then distributed to the symbols it defines, and every score carries a `Reasons` value that says where it came from. It is the order behind `repo_map`.

Ranking takes no token budget and writes nothing. The [map](map.md) cuts the list to a budget, and the engine records it.

## Responsibility

Turn a query, a list of focus files, the `MapConfig` and the prepared `Seeds` into one sorted list of `ScoredSymbol`.

## Interface

- `rank_symbols(store, config, query, focus_files, seeds)`: the ranked list. A missing query gives no terms, so nothing matches by name, body or note; focus, pins and whatever `Seeds` carries still apply.
- `ScoredSymbol`: `symbol_id`, `file_id`, `path`, `name`, `kind`, `line_start`, `line_end`, `signature`, `score` and `reasons`.
- `Reasons`: `score`, `file_rank`, `seeds`, `referenced_by`, `pinned`, `fts_hit`, `query_ident_match`, `note_hit`, `body_hit`, `semantic`, `entities`, `themes` and `implements`.
- `pagerank(n, edges, personalization)`, `hit_shares(hits)`, `fts_body_hits(store, terms)`, `is_support_file(path)` and `note_matches(text, terms)`.

The order of work is:

1. `query_terms` splits the query into identifier parts, lowercases them, drops stopwords and parts under two characters, and removes repeats.
2. Each term is a prefix search on `name` and `name_tokens` in `symbols_fts` and on `content` in `sections_fts`.
3. `build_graph` makes one edge per referencing file, defining file and name, weighted by the ref count divided by the number of files that define the name, and by `QUERY_IDENT_MULTIPLIER` (10) when the query names it.
4. Each file starts with weight 1 and gains its seeds. PageRank runs with `DAMPING` 0.85 for `ITERATIONS` (50).
5. A file's outgoing rank is distributed along its edges to the defining file and name. Symbols of one name in one file share that amount.
6. A file's hits share one extra file rank, and a symbol with a matching note gains one file rank more.

The seeds add to a file's starting weight, each at most once per file:

| seed | added | applies when |
|---|---|---|
| `focus` | `FOCUS_BOOST` (10) | the caller lists the file |
| `pinned` | `PIN_BOOST` (10) | `map.toml` pins the path |
| `query:<terms>` | `FTS_FILE_BOOST` (5) | a symbol name or section body in the file matches |
| `note` | `NOTE_BOOST` (5) | a note on the file or its symbol shares a whole word with the query |
| `semantic` | 5 × similarity | a section is among the `SEMANTIC_K` (20) nearest to the query vector, with a positive similarity |
| `entity:<name>` | `NOTE_BOOST` (5) | a section mentions a matched entity |
| `implements:<system>` | `IMPLEMENTS_BOOST` (2.5) | code is one of a matched process's step links (at most `LINK_LIMIT` per step) through a system name |
| `theme` | 5 × similarity | a section states one of the `THEME_K` (10) relations nearest to a theme, with a positive similarity |

## Depends on

- The [index tables](../schemas/index-tables.md): `symbols`, `refs`, `files`, the two full-text tables and the knowledge rows.
- `Seeds` from the [knowledge layer](knowledge-layer.md), which holds the query vector, the matched entities, the theme vectors and the implementing code.
- `map.toml`, through `MapConfig`, for pins, excludes and notes.

## Invariants

- `rank_symbols` calls no model. Vectors arrive in `Seeds`, so the same store, configuration, arguments and `Seeds` give the same order.
- The order is by score, highest first, then `path`, then `line_start`.
- A support file is never a candidate, but its refs stay in the graph, because tests are strong referrers of an interface. `is_support_file` matches a file name containing `.test.` or `.spec.`, or a directory in `SUPPORT_DIRS`. A document is never a support file.
- The support-file rule belongs to `rank_symbols`. `find_symbol`, `trace_path`, `changed` and `entities` do not apply it.
- A path excluded in `map.toml` leaves the graph: its symbols are not ranked and its refs add no edges. A skipped file is not in the graph either.
- An exclude ending in `/` covers a directory. A pin matches one exact path.
- A reference from a file to its own symbol is kept out of PageRank but counted in the distribution and in `referenced_by`, so a file cannot raise its own rank and local use still shows.
- Incoming edge rank is divided among same-named symbols of a file, and the hit bonus among the file's hits, so many definitions of one name do not fill the budget.
- The unreferenced sliver and the symbol-note bonus are per symbol and not divided.
- A symbol that nothing references scores `UNREFERENCED_FRACTION` (0.001) of its file's rank before any bonus, so it stays orderable.
- `hit_shares` normalises body ranks within the file before it compares them with similarities, which are on another scale.
- A name, entity, theme or `implements` hit adds 1, once, to the larger of the symbol's normalised body rank and its similarity.
- The query multiplier applies to a referenced name that is a query term, whose parts are all query terms, or that a symbol-name search matched.
- A body hit seeds its file and takes a share, but does not turn the multiplier on.
- `referenced_by` holds at most five files per symbol, by ref count and then path.
- Without models, name-matched entities and the `implements` seeds of name-matched processes still apply.
- `--no-models` on `eval` and `walk` withholds the `semantic` and `theme` seeds and every entity found by vector.
- The UI reads `seeds` for the exact string `focus` and the prefix `query:`, so renaming either silently changes what the panel says. It also reads `pinned`, which the `pinned` flag backs up.
- A reason is set only from data the score used or the index holds, because the UI turns each field into a statement to the person.

## Related

- [Map](map.md): cuts the ranking to a budget and renders it
- [Knowledge layer](knowledge-layer.md): builds the seeds
- [Journeys](journeys.md): the source of `implements` seeds
- [Seed](../terms/seed.md): extra starting weight
- [Budget](../terms/budget.md): the limit the map applies
- [Reason](../terms/reason.md): what is stored for each item
- [Ref](../terms/ref.md): what an edge is made of
- [map.toml](../schemas/map-toml.md): pins, notes and excludes
- [Symbol](../terms/symbol.md): what is ranked
