# Inferred types from record files: design

Date: 2027-01-01. Branch: `infer-v0`. Status: approved in conversation, section by section; sections 1 to 5 rewritten after the build to say what was built (see "Amendments").

## Purpose

A corpus often holds JSON whose shape is written down nowhere: fixtures, seeds, API samples, exports. A person understanding the corpus should see those shapes as named types and fields in the map, with the file and line each came from, next to the Prisma and SQL tables the index already shows.

The shapes are inferred with [quickertype](https://github.com/EloB/quickertype), a Rust port of quicktype, used as a library.

Success: the four fixture walks pass, every existing walk keeps its score, and tier one on the existing sets does not drop. Outcome: the walks hold; tier one on the docs set dropped from 0.736 to 0.694 (one gold of one question), so this criterion is not met. The cause and a reproduction on `main` are in the eval README; whether to accept it is the owner's call.

## Feasibility check (done before this design)

A throwaway program called `quickertype-core` 0.3.0 with default features off:

- One nested JSON sample came back as JSON Schema with three named definitions, each field's type, the required list, and a `date-time` format on a timestamp string.
- Inference took 3.7 ms.
- Eight crates are new to the lockfile: `quickertype-core`, `quickertype-js-compat`, `stacker`, `psm`, `saphyr-parser`, `arraydeque`, `ar_archive_writer`, `object` (the spike counted six).
- The stripped release binary was 8.6 MB against 0.3 MB for an empty program.
- The crate needs Rust 1.88; the workspace declares 1.85.

Not checked: Postman input, large files, and the crate built inside this workspace.

## Decisions

| question | decision |
|---|---|
| what quickertype is used for | inferring shapes of record-like JSON; nothing else |
| which files | files that look like records, by a rule on content |
| combining files | one set of types per file, named by the file |
| code links | by name, as every symbol, plus the sample file's path |
| judged on | a fixture, plus a survey of the pinned corpora |
| approach | quickertype to JSON Schema to symbols |

Rejected approaches: rendering TypeScript and indexing it as a file that is not on disk (no real provenance), and writing our own inference (no unions, enums, format detection or Postman). Our own inference stays the fallback if the dependency becomes a problem.

## 1. Sources and the record rule

**Scope:** `.json` files, and `.jsonl` and `.ndjson` as new extensions.

**A file is a record file when one of these holds:**

1. Its top-level value is an array with at least one element, and every element is an object.
2. Its top-level value is an object with at least one value that is such an array.
3. It is JSON Lines, and every non-empty line is an object.

A single top-level object with no array of objects is not a record file. This keeps `package.json`, `tsconfig.json` and translation files out. The survey (section 4) counts such files, so the rule can be revisited with evidence.

**Never inferred:** files the indexer already skips: lockfiles, secret files, ignored paths, documents over 256 KB, and documents averaging over 500 bytes a line (so a one-line JSON array gets no types).

**Where it runs:** in the document extractor, when the indexer reads the file. JSON files are read in the first pass, with the schema files. A new module `crates/singularrag-core/src/infer.rs` is the only place that names the crate. Its interface takes the file's text, whether it is JSON Lines, and the file stem, and returns a list of types, each with its fields. Nothing else sees quickertype's API.

**Re-indexing:** the rule has a version, `INFER_RULE`. It is a JSON file's whole stamp, and part of a code file's stamp only when the corpus has record files. Changing the rule or the crate version re-reads JSON files once; an existing index re-reads its JSON files once on upgrade. An index with no JSON files re-reads nothing, and one with no record files re-reads no code.

**The dependency:** `quickertype-core = { version = "=0.3.0", default-features = false }`. The workspace `rust-version` moves to 1.88, and `rust-toolchain.toml` is checked to satisfy it.

## 2. Symbols, names and lines

**Two new kinds, `type` and `field`,** in the existing `symbols` table. No new table and no store version change.

**Type names**

- The top-level type is the file stem, singular and in upper camel case: `users.json` gives `User`, `order-items.jsonl` gives `OrderItem`.
- For an object holding arrays, each array gives a type named by its key: `seed.json` with `users` and `teams` gives `User` and `Team`. Each array is inferred on its own, because quickertype merges two arrays of the same shape into one definition.
- A nested type is qualified by its parent: `User.Owner`. Two files may both give a `User`; they are told apart by path.

**Fields:** named `Type.field`, with the inferred type as the signature in short form: `string`, `integer`, `number`, `boolean`, `date-time`, `User.Owner`, `string[]`. A `?` marks a field not every record has; `| null` marks one that is null in some records. A detected enum is shown as its values, cut at the existing signature length limit.

**Lines**

- A type spans its first record, so a change inside that record is attributed to the type.
- A field points at the first occurrence of its key among that type's records, found from the JSON syntax tree the indexer already builds, not from quickertype.
- In JSON Lines, a field points at the first line that has the key.

**Key symbols:** unchanged. A top-level array never had key symbols; an object holding arrays keeps its own.

**Limits:** at most 200 fields per type and 50 types per file. What does not fit is dropped and not recorded.

## 3. Links, UI and serving

**Code links.** Refs match symbols by name, so code that references a type or class with an inferred type's name is linked to it, as with every other symbol. On top of that, a ref goes from a code file to a sample's top-level types when a string literal in the code (an import's source is one):

- starts with `./` or `../` and, resolved against the code file's folder, is the record file's path; or
- is the file's path from the corpus root, or ends with `/` and its last two path segments, or is those two segments. A bare file name is not enough, and a record file at the root links only through a relative string.

No links by field name.

**Inside a file:** a field holding a nested type has a ref to that type, as a foreign key links two tables.

**Documents and Journeys:** unchanged; prose that names a type matches by the existing name matching.

**UI**

- No new route. A type's detail panel lists its fields and signatures, reusing the Columns list built for tables, under the heading "Fields".
- A field holding a nested type is a button that opens that type.
- Inferred types and fields carry the text badge "inferred".
- The map is unchanged: it groups by file language.
- The tree served to the UI carries, for a field, the nested type its signature names.

**Agent tools:** unchanged.

## 4. Walks, corpora and the gate

**Fixture `records-mini`,** written by the fixture module:

- `fixtures/invoices.json`: an array of objects with an optional field, a null, a nested `customer`, and a date.
- `data/seed.json`: an object holding two arrays.
- `logs/deliveries.jsonl`.
- `config/billing.json` and a translations file, which must give no types.
- Two code files: one names `fixtures/invoices.json` in a string inside a function, one imports `data/seed.json`.
- One document that names a type in prose.

**Four walks, one per kind:** locate a type; locate a field; a connection walk from the type to the function that names the file; a change walk on a copy of the fixture that adds a field and expects it after a re-index.

**Survey:** a read-only count over the pinned corpora (umami at ec0ff50, hono, this repository): JSON files, files passing the record rule, single-object files, and the types and fields they would give. It is written to the eval record.

- A corpus with at least five record files gets four walks of its own.
- If none has that many, the finding is recorded and the feature is stated as unproven on real repositories.

**Gate**

- The four fixture walks pass.
- Every existing walk keeps its score.
- Tier one on the existing sets does not drop. It is run; see the outcome under Success.

A personal or private corpus is never used, and no change walk runs against the working repository.

## 5. Errors, security, testing, non-goals

**Errors: skip, never fail the refresh**

| condition | result |
|---|---|
| not valid JSON | as today: no symbols, a skip reason |
| quickertype returns an error | no inferred types; the file is indexed as before; nothing is recorded |
| the JSON Schema has a shape `infer.rs` does not understand | the same |
| over the document limits | skipped whole, as before |
| over the type and field limits | cut, not recorded |
| a JSON Lines line that is not an object | not a record file |

A test feeds malformed input through `infer.rs` to confirm it gives no types and does not panic.

**Security**

- The crate is built without its `fs` and `http` features; it receives only text the indexer already read.
- Sample values are never stored. Key names, inferred types and detected enum values are.
- A field whose key contains `password`, `token`, `secret` or `key` shows its type and never enum values.
- The version is pinned exactly. The Apache-2.0 licence and NOTICE are recorded in the repository.

**Testing, written first**

- `infer.rs`: the three record shapes, the two non-record shapes, names from file and key, nested qualification, `?` and `| null`, enum cut-off, secret-looking keys, limits, malformed input.
- Lines: each field points at the right key line, in JSON and JSON Lines.
- Indexer: record files get types; other JSON is unchanged; the stamp moves only for JSON files when `INFER_RULE` changes.
- Links: an import and a path-ending string link; a bare file name does not.
- UI: the Fields list, the nested-type button, the badge, and an axe run on the type detail.
- The four fixture walks and the existing suites.

**Non-goals**

Postman collections, JSON Schema files, GraphQL, YAML or CSV records, single-object files, merging types across files, links by field or type name, generating code, quickertype's output languages in the UI, a switch in `map.toml`, and any change to the agent tools.

**Knowledge bundle:** a new decision concept for inferred types as symbols, updates to the indexer and index-tables concepts, and a log line, all as drafts.

## Amendments

The sections above say what was built. They differ from what was first approved in these ways, all found by reading the indexer or by building:

- **Size:** the existing document limits apply (256 KB, 500 bytes a line); the 8 MB limit was dropped.
- **Key symbols:** nothing is dropped; record files had none to drop.
- **Recording failures:** there is nowhere to record them.
- **Links:** refs match by name, so name links cannot be switched off for a plainly named type. Plain names were kept, decided with the owner on 2027-01-01.
- **Imports:** the indexer resolves none; the path rule reads string literals.
- **Same-shaped arrays:** each array of an object is inferred on its own.
- **The served tree:** the server now attaches a field's nested type, as it does a column's foreign key.
- **Upgrade:** a `.jsonl` or `.ndjson` file that an older build skipped as `unsupported-language` is read once by this build without having changed.
- **Enums:** quickertype names a detected enum as a definition of its own; its values are shown sorted, and never under a secret-looking key.
- **Gate:** tier one on the docs set dropped; see Success.

## Open points, answered by the build

- Key lines come from a second parse of the file with the JSON grammar the indexer already ships; no new parser was added.
- The release binary grows from 17.3 MB to 23.5 MB.
- quickertype's nested names cannot be steered; `infer.rs` qualifies each definition by its parent.

## What the survey found

The numbers are in the eval README, "Inferred types: survey of the pinned corpora". Three findings bear on this design:

- The record rule admits settings files: eight of hono's nine record files are `tsconfig.json` files with a `references` array.
- The path rule links nothing on the one real corpus with record files, because its tests name fixtures by bare file name.
- One tier-one docs question lost a gold because five JSON Lines files are now indexed at all; the same drop reproduces on `main` by adding five small documents.
