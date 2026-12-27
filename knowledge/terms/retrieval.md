---
type: Term
title: Retrieval
description: The stored record of one tool call, with who asked, what was asked and which symbols were served or cut
status: draft
sources:
  - resource: crates/singularrag-core/src/store/schema.rs
    title: The retrievals and retrieval_items tables
  - resource: crates/singularrag-core/src/engine.rs
    title: record_retrieval
  - resource: crates/singularrag/src/serve/queries.rs
    title: Session labels and listing
  - resource: ui/src/components/RetrievalsRail.tsx
    title: The list of retrievals
  - resource: ui/src/lib/join.ts
    title: Joins items to current symbols
---
A retrieval is one row in `retrievals` for a `repo_map`, `find_symbol`, `entities`, `trace_path` or `changed` call: the session key, the tool, the query, the focus files, the budget or limit and the state of the index. Its `retrieval_items` hold the served symbols and at most 25 of the next ones, each with path, name, line, rank, score, a served flag and reasons. The rail in the UI lists retrievals grouped by a session label read from the key, such as the name of the MCP client, `CLI` or `UI`. The UI joins each item to a current symbol by id when path and name agree, otherwise by path and name at the nearest line, and drops an item that matches none.

## Related

- [Reason](reason.md): stored with every item
- [Budget](budget.md): decides what a map serves
- [Freshness](freshness.md): the index state a retrieval records
- [Map](../components/map.md): records one
- [HTTP API](../interfaces/http-api.md): lists them
