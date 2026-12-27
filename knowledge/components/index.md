# Components

The units of the architecture, one responsibility each.

* [Extraction](extraction.md) - Turns the text of one code, document or schema file into definition and reference tags, with no model.
* [Indexer](indexer.md) - Walks the workspace and writes files, symbols, refs, full-text rows and the extraction queue for what changed.
* [Store](store.md) - One SQLite connection to .singularrag/index.db that creates the schema and rebuilds it when the version differs.
