---
type: Decision
title: Tables as symbols
description: Database tables and columns enter the index as symbols of kind table and column, not as knowledge-graph entities.
status: draft
resource: docs/superpowers/specs/2026-10-15-singularrag-schema-design.md#context
---
A table or column read from a Prisma schema or SQL DDL is a row of `symbols`, like a function or a section. It is ranked, listed, diffed and referenced by the code that handles those.

## Decision

Index tables and columns as symbols of kind `table` and `column`.

## Context

`docs/superpowers/specs/2026-10-15-singularrag-schema-design.md` asks that a person find where a table is defined, which code uses it, how it relates to other tables and processes, and what a migration touches, with no model call per table. Every view already renders symbols, and the walks already grade them.

## Alternatives set aside

- Knowledge-graph entities: the views and graders that handle symbols would need a second path for tables.
- Both symbols and entities: two representations of one table can drift apart.

## Consequences

- One code path serves tables: a foreign key is a ref, and blast radius and the changed list work unchanged.
- The graph view stays file-level: a schema file is one node, with no node per table.
- A process step reaches a table by matching names, through the implemented-by links.
- Code that reads or writes a column is not linked to it: table mentions in code name tables only, because names such as `created_at` appear nearly everywhere.
- Code links to tables are by name, so a table with a common name such as `share` collects refs from strings that are not table uses (`eval/README.md`, "Schema sources").
- Revisit when a walk fails because the file node hides the answer.

## Related

- [Extraction](../components/extraction.md): parses the schemas and finds table mentions
- [Indexer](../components/indexer.md): builds the table vocabulary
- [Index tables](../schemas/index-tables.md): `symbols`, `refs` and `table_names`
- [Journeys](../components/journeys.md): steps that reach tables
- [Symbol](../terms/symbol.md): what a table is in the index
- [Per-file vocabulary stamp](per-file-vocabulary-stamp.md): keeping code refs current
