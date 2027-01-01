# Inferred types from record files: design

Date: 2027-01-01. Branch: `infer-v0`. Status: approved in conversation, section by section.

## Purpose

A corpus often holds JSON whose shape is written down nowhere: fixtures, seeds, API samples, exports. A person understanding the corpus should see those shapes as named types and fields in the map, with the file and line each came from, next to the Prisma and SQL tables the index already shows.

The shapes are inferred with [quickertype](https://github.com/EloB/quickertype), a Rust port of quicktype, used as a library.

Success: the four fixture walks pass, every existing walk keeps its score, and tier one on the existing sets does not drop.

## Feasibility check (done before this design)

A throwaway program called `quickertype-core` 0.3.0 with default features off:

- One nested JSON sample came back as JSON Schema with three named definitions, each field's type, the required list, and a `date-time` format on a timestamp string.
- Inference took 3.7 ms.
- Six crates are new to the lockfile: `quickertype-core`, `quickertype-js-compat`, `stacker`, `psm`, `saphyr-parser`, `arraydeque`.
- The stripped release binary was 8.6 MB against 0.3 MB for an empty program.
- The crate needs Rust 1.88; the workspace declares 1.85.

Not checked: Postman input, large files, and the crate built inside this workspace.

## Decisions

| question | decision |
|---|---|
| what quickertype is used for | inferring shapes of record-like JSON; nothing else |
| which files | files that look like records, by a rule on content |
| combining files | one set of types per file, named by the file |
| code links | by the sample file's path only |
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

**Never inferred:** files the indexer already skips (lockfiles, secret files, ignored paths), and files over 8 MB.

**Where it runs:** in the indexer, in the pass that reads the file. A new module `crates/singularrag-core/src/infer.rs` is the only place that names the crate. Its interface takes the file's text, whether it is JSON Lines, and the file stem, and returns a list of types, each with its fields. Nothing else sees quickertype's API.

**Re-indexing:** the rule has a version, `INFER_RULE`, that is part of the per-file stamp for JSON files, as `MENTION_RULE` is for code. Changing the rule or the crate version re-reads JSON files once. An index with no JSON files re-reads nothing.

**The dependency:** `quickertype-core = { version = "=0.3.0", default-features = false }`. The workspace `rust-version` moves to 1.88, and `rust-toolchain.toml` is checked to satisfy it.

## 2. Symbols, names and lines

**Two new kinds, `type` and `field`,** in the existing `symbols` table. No new table and no store version change.

**Type names**

- The top-level type is the file stem, singular and in upper camel case: `users.json` gives `User`, `order-items.jsonl` gives `OrderItem`.
- For an object holding arrays, each array gives a type named by its key: `seed.json` with `users` and `teams` gives `User` and `Team`.
- A nested type is qualified by its parent: `User.Owner`. Two files may both give a `User`; they are told apart by path.

**Fields:** named `Type.field`, with the inferred type as the signature in short form: `string`, `integer`, `number`, `boolean`, `date-time`, `User.Owner`, `string[]`. A `?` marks a field not every record has; `| null` marks one that is null in some records. A detected enum is shown as its values, cut at the existing signature length limit.

**Lines**

- A type points at the line where its first record starts.
- A field points at the first occurrence of its key among that type's records, found from the JSON syntax tree the indexer already builds, not from quickertype.
- In JSON Lines, a field points at the first line that has the key.

**Key symbols:** a record file drops its dotted-path key symbols (`0.email`, `1.email`), which the types replace. Every other JSON file keeps them unchanged.

**Limits:** at most 200 fields per type and 50 types per file. What does not fit is dropped, and the count is recorded with the skip reasons the indexer reports.

## 3. Links, UI and serving

**Code links, by path only.** A ref goes from a code file to a sample's top-level types when the code:

- imports or requires the JSON file, resolved as relative imports already are; or
- holds a string literal that ends with the file's path from the corpus root, or with its last two path segments. A bare file name is not enough.

No links by field name or by type name.

**Inside a file:** a field holding a nested type has a ref to that type, as a foreign key links two tables.

**Documents and Journeys:** unchanged; prose that names a type matches by the existing name matching.

**UI**

- No new route. A type's detail panel lists its fields and signatures, reusing the Columns list built for tables, under the heading "Fields".
- A field holding a nested type is a button that opens that type.
- Inferred types and fields carry the text badge "inferred".
- On the map, inferred types join the schema language group.

**Agent tools:** unchanged.

## 4. Walks, corpora and the gate

**Fixture `records-mini`,** written by the fixture module:

- `fixtures/users.json`: an array of objects with an optional field, a null, a nested `owner`, and a date.
- `data/seed.json`: an object holding two arrays.
- `logs/events.jsonl`.
- `package.json` and a translations file, which must give no types.
- Two code files: one imports `users.json`, one names `data/seed.json` in a string.
- One document that names a type in prose.

**Four walks, one per kind:** locate a type; locate a field; a connection walk from the importing code file to the type; a change walk on a copy of the fixture that adds a field and expects it after a re-index.

**Survey:** a read-only count over the pinned corpora (umami at ec0ff50, hono, this repository): JSON files, files passing the record rule, single-object files, and the types and fields they would give. It is written to the eval record.

- A corpus with at least five record files gets four walks of its own.
- If none has that many, the finding is recorded and the feature is stated as unproven on real repositories.

**Gate**

- The four fixture walks pass.
- Every existing walk keeps its score.
- Tier one on the existing sets does not drop. Dropping key symbols for record files could move it, so it is run.

A personal or private corpus is never used, and no change walk runs against the working repository.

## 5. Errors, security, testing, non-goals

**Errors: skip, never fail the refresh**

| condition | result |
|---|---|
| not valid JSON | as today: no symbols, a skip reason |
| quickertype returns an error | no inferred types, skip reason "inference failed", key symbols kept |
| the JSON Schema has a shape `infer.rs` does not understand | the same |
| over 8 MB, or over the type and field limits | skipped or cut, count recorded |
| a JSON Lines line that is not an object | not a record file |

A test feeds malformed input through `infer.rs` to confirm it returns an error and does not panic.

**Security**

- The crate is built without its `fs` and `http` features; it receives only text the indexer already read.
- Sample values are never stored. Key names, inferred types and detected enum values are.
- A field whose key contains `password`, `token`, `secret` or `key` shows its type and never enum values.
- The version is pinned exactly. The Apache-2.0 licence and NOTICE are recorded in the repository.

**Testing, written first**

- `infer.rs`: the three record shapes, the two non-record shapes, names from file and key, nested qualification, `?` and `| null`, enum cut-off, secret-looking keys, limits, malformed input.
- Lines: each field points at the right key line, in JSON and JSON Lines.
- Indexer: record files get types and lose key symbols; other JSON is unchanged; the stamp moves only for JSON files when `INFER_RULE` changes.
- Links: an import and a path-ending string link; a bare file name does not.
- UI: the Fields list, the nested-type button, the badge, and an axe run on the type detail.
- The four fixture walks and the existing suites.

**Non-goals**

Postman collections, JSON Schema files, GraphQL, YAML or CSV records, single-object files, merging types across files, links by field or type name, generating code, quickertype's output languages in the UI, a switch in `map.toml`, and any change to the agent tools.

**Knowledge bundle:** a new decision concept for inferred types as symbols, updates to the indexer and index-tables concepts, and a log line, all as drafts.

## Amendments found while writing the plan

Reading the indexer changed five things. The plan follows these; the sections above are rewritten to match in the plan's last task.

- **Size:** JSON over 256 KB is already skipped as too large, and a file averaging over 500 bytes a line as minified. Those limits stay; the 8 MB limit is dropped.
- **Key symbols:** a top-level array has only a document symbol today, so there is nothing to drop. Record files gain types and lose nothing.
- **Recording failures:** a file is indexed or skipped with one reason. A failed inference, or fields over the limits, is not recorded anywhere.
- **Links:** refs match symbols by name. Type names stay plain, so code that references a type or class with the same name is linked as well as code that names the file's path. Decided with the owner on 2027-01-01.
- **Imports:** the indexer resolves none. The path rule reads string literals, which an import's source is; a relative string is resolved against the code file's folder.

## Open points

- Whether the existing JSON syntax tree gives key lines cheaply for large arrays, or needs its own pass.
- How much the release binary grows inside this workspace; the 8 MB figure is from a standalone program.
- Whether quickertype's naming for nested types can be steered, or `infer.rs` renames definitions after the fact.
