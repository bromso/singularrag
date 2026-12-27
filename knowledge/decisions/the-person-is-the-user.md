---
type: Decision
title: The person is the user
description: singularrag is judged by walks a person takes through its UI; the agent tools are frozen and tier two is not a release gate.
status: draft
resource: docs/superpowers/specs/2026-10-12-singularrag-walks-design.md#1-product-statement
sources:
  - resource: eval/README.md#tier-two
    title: The agent runs behind the decision
---
singularrag is a tool for a person understanding a corpus: a repository, a handbook, a notes folder, or several together. A coding agent reads the same index, but serving it better is not the job the project is judged on.

Everything served carries provenance, and the measure is whether the UI surfaces the answer to a person's question.

## Decision

Judge a release by the walks through the UI's data paths with tier one underneath, freeze the MCP tools, the hook and `init`, and retire tier two as a gate.

## Context

`eval/README.md` ("Tier two") records five runs on three corpora. On the GitLab handbook all sixteen questions score 1.00 with and without the tools, and the tools add 46% cost. On the same questions tier one at 4096 tokens reads 0.500 before extraction with seeds off, 0.688 after extraction with seeds off and 0.938 after extraction with seeds on. The retrieval works; an agent that can search does not need it on a corpus of up to about a thousand sections. One hono run on an earlier model earns its place under the paired rule; the three runs on the later model do not.

The map, the knowledge graph, Journeys and the retrieval panel are what a person uses, and walks measure them (`docs/superpowers/specs/2026-10-12-singularrag-walks-design.md`).

## Alternatives set aside

- Keep improving the agent side: on the documents corpus the map replaces about half of the agent's searches and costs more than the searches it replaces (`eval/README.md`, "Tier two on documents").
- Gate on both: it holds releases to a result the runs say a better map does not change.
- Remove the MCP tools: they work, keep their tests and give an agent the same index.

## Consequences

- Tier two's records and harness stay in the repository; no work is scheduled to improve its numbers.
- The frozen tools get bug fixes and no features.
- A new source ships with walks of its own.
- A walk says an answer is reachable, not that the UI is pleasant or fast.
- Revisit when a corpus too large or too plain to search by keyword, or an agent that may not read files, is measured.

## Related

- [Walks](../components/walks.md): the gate
- [Run the walks](../runbooks/run-the-walks.md): the procedure per release
- [MCP tools](../interfaces/mcp-tools.md): the frozen side
- [HTTP API](../interfaces/http-api.md): the person's side
