---
type: Component
title: Extraction
description: Turns the text of one code, document or schema file into definition and reference tags, with no model.
status: draft
resource: crates/singularrag-core/src/lang.rs
sources:
  - resource: crates/singularrag-core/src/doc.rs
    title: Document sections, keys and mentions
  - resource: crates/singularrag-core/src/schema.rs
    title: Tables, columns and table mentions
  - resource: crates/singularrag-core/src/index.rs
    title: Which extractor runs and which checks precede it
---
Extraction reads one file's text and returns `Tag`s. A definition tag becomes a symbol and any other tag becomes a ref. The extension picks the language, and the language puts the file in one of three categories: code, document or schema.

Extraction is deterministic. It calls no model, opens no database connection and runs nothing it reads. The entities and processes that a local model finds in sections are a separate layer.

## Responsibility

Name what a file defines and what it mentions, with line numbers and a one-line signature, and for documents the body text of each section.

## Interface

- `Language::from_path(path)`: the language for an extension, or `None`, which the indexer records as `unsupported-language`.
- `is_document()`, `is_schema()`: the category. A language that is neither is code.
- `extract_tags(language, source)`: the tags of any category.
- `doc::extract(language, source, stem)`: `tags`, `bodies` and `mentions` of a document.
- `schema::extract(language, source)`: `tags` and `aliases` of a schema file.
- `schema::table_mentions(language, source, vocabulary)`: where code names a table.

## Depends on

- `tree-sitter-tags` with each grammar's `tags.scm` for code, plus one added query for Rust calls through a path (`RUST_CALLS`).
- The tree-sitter grammars for Markdown, HTML, CSS, JSON, YAML and TOML.
- Hand-written scanners and regular expressions for Prisma and SQL.

## Invariants

- Code is TypeScript, TSX, JavaScript and Rust. Documents are Markdown, HTML, CSS, JSON, YAML, TOML and text. Schemas are `.prisma` and `.sql`.
- A code signature is the definition's first line, cut before a body brace, a comment or a quoted literal (and for Rust before `;` or `where`), and capped at `SIGNATURE_MAX` (160) characters. It is what a map shows, so loosening the cut puts source text in front of the agent.
- A config document (JSON, YAML, TOML) gives a `key` symbol per key path to depth 2 (`MAX_KEY_DEPTH`), with the signature `path: type` and never the value. Its `document` symbol's signature is the format name.
- Markdown headings to level 3 (`MAX_HEADING_LEVEL`) become `section` symbols and deeper ones fold into their parent. Fenced code and front matter are left out of bodies and mentions.
- HTML gives a `section` for each heading `h1` to `h6` and an `element` for each `id`.
- CSS gives a `rule` for each top-level selector list, and one for each `@media`, `@supports` or `@keyframes` block.
- Each document has one `document` symbol named by its file stem, which is what a wiki link or a relative link resolves to.
- Document mentions come from Markdown, HTML and text: a code span holding one identifier, a wiki link and the file stem of a link that is not a URL, `mailto:` or an anchor.
- The indexer skips a document over `DOC_MAX_BYTES` (256 KiB) or with an average line over 500 bytes (`MINIFIED_AVG_LINE`) before extraction runs; `doc::extract` checks neither.
- A schema gives `table` and `column` symbols under database names: Prisma `@@map` and `@map` replace model and field names, and a column is named `table.column`. A SQL view is a `table` with no columns.
- Only `model` blocks of a Prisma file become tables; `enum`, `view` and `type` blocks give none.
- SQL `DROP` and `RENAME` are not applied, so a folder of migrations can list tables and columns that the database no longer has.
- A foreign key is a ref named after the referenced table, at the column's line when this file has defined the column, else at the line of the relation or constraint.
- `INSERT` statements and `COPY` data produce nothing. A statement that no pattern matches costs only itself and a schema file does not fail, but an unclosed quote or block comment in SQL swallows what follows it.
- A column's signature is its declaration as written, default values included. The rule that no literal reaches a signature does not hold for schema files.
- Code names a table only through a property after a dot (`member_expression`, `field_expression`) or a word inside a string or template literal. A plain identifier never counts, because tables are often named like variables. The ref carries the table name, whichever alias matched.

## Related

- [Indexer](indexer.md): runs the extractors and writes their tags
- [Symbol](../terms/symbol.md): what a definition tag becomes
- [Section](../terms/section.md): a document symbol with a body
- [Ref](../terms/ref.md): what any other tag becomes
