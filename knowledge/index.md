---
okf_version: "0.2"
---
# singularrag knowledge

singularrag is a local, model-optional tool for a person understanding a corpus. It indexes code, text documents and database schemas (Prisma, SQL DDL) from one or several folders into a single SQLite map, extracts people, systems, concepts, processes and their steps with a local Ollama model, and shows the result as a ranked map, a knowledge graph, Journeys and a retrieval panel where every item carries its provenance. The same index is served to coding agents over MCP; that side is frozen. The person is the user.

This bundle is the truth about how it is built and why. It is an [Open Knowledge Format](https://github.com/googlecloudplatform/open-knowledge-format) bundle: every `.md` file in the six directories, other than `index.md`, is a concept with `type`, `title`, `description` and `status` in its frontmatter; `stable` concepts carry the date a person last checked them, and the lint fails when the code they name in `resource` or `sources` has changed since, committed or not. Run the lint with `bun knowledge/lint.ts`; `--fix` regenerates the indexes.

Start here, in order: [Indexer](components/indexer.md), [Store](components/store.md), [Index tables](schemas/index-tables.md), [Ranking](components/ranking.md), [Map](components/map.md), then the [Decisions](decisions/) before changing anything they constrain. The [Terms](terms/) define the words the rest use.

<!-- generated -->

# Directories

* [Components](components/) - The units of the architecture, one responsibility each.
* [Schemas](schemas/) - The data shapes the code reads and writes.
* [Interfaces](interfaces/) - What a person or an agent calls: MCP tools, CLI, HTTP routes, UI views.
* [Runbooks](runbooks/) - Procedures with commands and the output that says they worked.
* [Decisions](decisions/) - Rulings that constrain future work, with their reasons and costs.
* [Terms](terms/) - The glossary the other concepts use.
