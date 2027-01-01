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
- `extract_tags(language, source)`: the tags of any category. For a document it passes an empty stem, so the `document` tag has no name; the indexer calls `doc::extract` with the stem instead.
- `doc::extract(language, source, stem)`: `tags`, `bodies` and `mentions` of a document, and `owns`: for each section of a Markdown, HTML or text file, the byte ranges of the source it owns and where its direct subsections start. The [passage](passage.md) reads text through `owns`; nothing in the index is built from it.
- `schema::extract(language, source)`: `tags` and `aliases` of a schema file.
- `schema::table_mentions(language, source, vocabulary)`: where code names a table.

## Depends on

- `tree-sitter-tags` with each grammar's `tags.scm` for code, plus one added query for Rust calls through a path (`RUST_CALLS`).
- The tree-sitter grammars for Markdown, HTML, CSS, JSON, YAML and TOML.
- Hand-written scanners and regular expressions for Prisma and SQL.

## Invariants

- Code is TypeScript, TSX, JavaScript and Rust. Documents are Markdown, HTML, CSS, JSON, YAML, TOML and text. Schemas are `.prisma` and `.sql`.
- A code signature is the definition's first line, cut before a comment or a quoted literal, before a body brace outside `(...)` and `[...]`, after a `=>` outside brackets in TypeScript and JavaScript, and in Rust before `;` or `where`; it is capped at `SIGNATURE_MAX` (160) characters. It is what a map shows, so loosening the cut puts source text in front of the agent.
- A config document (JSON, YAML, TOML) gives a `key` symbol per key path to depth 2 (`MAX_KEY_DEPTH`), with the signature `path: type` and never the value. Its `document` symbol's signature is the format name.
- Markdown headings to level 3 (`MAX_HEADING_LEVEL`) become `section` symbols and deeper ones fold into their parent. Fenced code and front matter are left out of bodies and mentions.
- HTML gives a `section` for each heading `h1` to `h6` and an `element` for each `id`, both only for an element that opens with a start tag: a self-closing tag, `<script>` and `<style>` give neither.
- CSS gives a `rule` for each top-level selector list and each top-level `@media`, `@supports` or `@keyframes` block; nothing nested gives one.
- Each document has one `document` symbol named by its file stem, which is what a wiki link or a relative link resolves to.
- Document mentions come from Markdown, HTML and text: a code span holding one identifier, a wiki link and the file stem of a link that is not a URL, `mailto:` or an anchor.
- The indexer skips a document over `DOC_MAX_BYTES` (256 KiB) or with an average line over 500 bytes (`MINIFIED_AVG_LINE`) before extraction runs; `doc::extract` checks neither.
- A schema gives `table` and `column` symbols under database names: Prisma `@@map` and `@map` replace model and field names, and a column is named `table.column`. A SQL view is a `table` with no columns.
- Only `model` blocks of a Prisma file become tables; `enum`, `view` and `type` blocks give none.
- SQL `DROP` and `RENAME` are not applied, so a folder of migrations can list tables and columns that the database no longer has.
- A foreign key is a ref named after the referenced table, at the column's line when this file has defined the column, else at the line of the relation or constraint.
- `INSERT` statements and `COPY` data produce nothing. A statement that no pattern matches costs only itself and a schema file does not fail, but a quote the scanner cannot pair (unclosed, or escaped with a backslash) or an unclosed block comment swallows what follows.
- A column's signature is the text after its name (type and attributes), whitespace collapsed and capped, default values included. SQL comments are blanked; a trailing comment on a Prisma field line stays. Hazard: a literal in a `DEFAULT` or `@default`, or a remark in a Prisma comment, reaches the map an agent reads unless the secret check catches it and skips the whole file.
- The signature cut is a code rule. A document's signature is source text (first line, heading, selector) and a column's is its declaration, literals included; only config documents withhold values.
- The extraction and embedding caches are keyed by a model and the hash of a section's body, so a change to how `doc.rs` builds bodies costs model calls for every section whose text shifts when its file is indexed again.
- `table_mentions` adds a table ref in two cases only. A property counts when a method is called on it (`prisma.client.website.findMany()`, `tx.session.create()`), so reading a field such as `row.website` does not. A word inside a string or template literal counts in table position, directly after `from`, `join`, `into`, `update` or `table`, with an opening quote or a schema prefix allowed; a keyword elsewhere in the string is not enough, so import paths, i18n keys, URL paths and prose stay out. A plain identifier never counts, because tables are often named like variables. A string that names a table only as a column qualifier (`website_event.created_at`) or second in a comma list adds no ref. `MENTION_RULE` is the rule's version. The ref carries the table name, whichever alias matched. Ordinary call and type refs are separate and join by name like any other.

## Related

- [Indexer](indexer.md): runs the extractors and writes their tags
- [Symbol](../terms/symbol.md): what a definition tag becomes
- [Section](../terms/section.md): a document symbol with a body
- [Ref](../terms/ref.md): what any other tag becomes
- [Index tables](../schemas/index-tables.md): where tags are stored
- [Tables as symbols](../decisions/tables-as-symbols.md): why tables are tags
- [Per-file vocabulary stamp](../decisions/per-file-vocabulary-stamp.md): when table mentions are read again
