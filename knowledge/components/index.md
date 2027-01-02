# Components

The units of the architecture, one responsibility each.

* [Extraction](extraction.md) - Turns the text of one code, document or schema file into definition and reference tags, with no model.
* [Indexer](indexer.md) - Walks the workspace and writes files, symbols, refs, full-text rows and the extraction queue for what changed.
* [Journeys](journeys.md) - Stores a process as ordered steps with roles and systems, and derives the code that implements each step.
* [Knowledge layer](knowledge-layer.md) - Embeds document sections, extracts entities, relations and steps with a local model, and matches them to queries.
* [Map](map.md) - Renders ranked symbols into the budgeted repo_map text and defines the header line that tool responses start with.
* [Passage](passage.md) - Reads the text of one section or symbol from disk, exactly as written, after checking that the file is the one that was indexed.
* [Ranking](ranking.md) - Scores symbols by personalised PageRank over the file graph, seeded by the query, the configuration and the knowledge layer.
* [Store](store.md) - One SQLite connection to .singularrag/index.db that creates the schema and rebuilds it when the version differs.
* [Walks](walks.md) - Runs scripted questions against the data paths the UI renders and reports, per walk, whether the gold answer is reachable.
