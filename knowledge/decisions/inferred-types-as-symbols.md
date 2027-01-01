---
type: Decision
title: Inferred types as symbols
description: Record-like JSON and JSON Lines files get symbols of kind type and field, inferred with quickertype and placed on the lines of the JSON.
status: draft
resource: docs/plans/2027-01-01-inferred-types-design.md
sources:
  - resource: crates/singularrag-core/src/infer.rs
    title: The record rule, the quickertype call, lines and path mentions
  - resource: crates/singularrag-core/src/index.rs
    title: The first pass, the record stamp and the code stamp
---
A JSON file whose content is records has a shape that is written down nowhere. The index infers that shape and stores it as symbols, so a person sees a fixture's or an export's types and fields next to the tables a schema declares.

## Decision

Infer types from record files with `quickertype-core`, and index them as symbols of kind `type` and `field`.

## Context

`docs/plans/2027-01-01-inferred-types-design.md` asks that shapes found only in sample data appear in the map with the file and line they came from. Tables and columns are already symbols ([Tables as symbols](tables-as-symbols.md)), and every view and grader handles symbols.

A record file is a `.json` file whose top-level value is a non-empty array of objects, or an object with at least one value that is such an array, or a `.jsonl` or `.ndjson` file whose non-empty lines are all objects. A lone object is not records: nothing tells a single record from a settings file.

## Alternatives set aside

- Rendering TypeScript and indexing it as a file that is not on disk: the symbols would have no real lines.
- Inference written here: no unions, formats or enums, and no path to Postman collections later.
- File-qualified type names (`users.User`), to keep code links to the path rule alone: longer names, and prose that says `User` would no longer match.

## Consequences

- A type is named after its file (`users.json` gives `User`) or, in an object holding arrays, after the array's key. A nested object is a type qualified by its parent (`User.Owner`). A field is `Type.field`, with its inferred type as the signature: `?` when some records lack it, `| null` when some hold null.
- A type spans its first record. A field sits on the first line that has its key, found from the JSON itself; quickertype reports no positions.
- An object holding arrays is inferred one array at a time. Given the whole object, quickertype merges two arrays of the same shape into one definition.
- Refs match by name, so code that references a type or class called `User` is linked to an inferred `User`. On top of that, a code file with a string literal that names a record file's path gets a ref to that file's top-level types. A bare file name is not enough.
- Sample values are not stored, with one exception: a string field that quickertype judges an enum (repeated values over enough records) shows its values, sorted. A field whose key contains `password`, `token`, `secret` or `key` never does.
- At most 50 types per file and 200 fields per type. What does not fit is dropped without a record.
- A failed inference leaves the file indexed without types. It is not recorded.
- The document limits apply first: a JSON file over 256 KiB, or averaging over 500 bytes a line, is skipped whole and gets no types.
- The binary links `quickertype-core` 0.3.0 and the workspace needs Rust 1.88.
- Revisit the record rule when a corpus shows many single-record files worth reading.

## Related

- [Indexer](../components/indexer.md): reads JSON files first and stamps them
- [Index tables](../schemas/index-tables.md): `symbols`, `refs` and `files.vocab`
- [Tables as symbols](tables-as-symbols.md): the same choice for declared shapes
- [Per-file vocabulary stamp](per-file-vocabulary-stamp.md): how a stamp forces one re-read
- [Symbol](../terms/symbol.md): what a type is in the index
