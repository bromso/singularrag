# Log

- 2027-01-01 a new component, passage: a selected symbol's text is read from disk as exact slices and served by `GET /api/passage`; extraction reports each section's own ranges beside its body
- 2027-01-01 record-like JSON and JSON Lines files get inferred `type` and `field` symbols; JSON files are read in the first pass and stamped with the inference rule; a new decision, inferred types as symbols
- 2026-12-31 the bundle is published as a site from `site/`, read in place; the maintenance runbook lists the site's checks
- 2026-12-29 steps of a process stay grouped by file; `index_version` covers the vocabulary stamp; the store rebuild is one transaction and a file without a version is rebuilt; extraction and steps answers are cached per extract model, recorded in meta `extract_model`
- 2026-12-29 indexer, store, index tables and MCP tools re-checked against the code: 2 false and 23 imprecise claims corrected, sources trimmed to the files each page depends on; cache reuse after a rebuild moved from the store to the knowledge layer
- 2026-12-28 table mentions narrowed to called properties and table position in strings; the stamp covers the rule's version
- 2026-12-27 the read hook prints nothing instead of allow, and saving the map checks root names; both hazards removed from the MCP tools and the HTTP API
- 2026-12-27 added the maintenance runbook; entry points state that the first wave is draft; hazards marked; lint: shallow clones, untracked paths, non-Markdown files, empty sections
- 2026-12-27 first wave complete: 30 concepts, all draft; walks, three runbooks, three decisions; links closed
- 2026-12-27 added the MCP tools, the HTTP API, map.toml, workspace.toml and the generated CLI reference
- 2026-12-27 added ranking, map, the knowledge layer and journeys
- 2026-12-27 added indexer, store, extraction and the index tables
- 2026-12-27 added the ten terms
- 2026-12-27 created the bundle: lint, generated indexes, the six directories
