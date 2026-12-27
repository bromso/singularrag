---
type: Runbook
title: Re-extract a corpus
description: Refills a corpus's entities, relations, processes and steps by leaving serve running until the queue is drained.
status: draft
tags: [ollama]
sources:
  - resource: crates/singularrag-core/src/knowledge.rs
    title: The queue, attempts and caches
  - resource: crates/singularrag-core/src/store/mod.rs
    title: What a version change drops
  - resource: crates/singularrag/src/main.rs
    title: The index, doctor and serve commands
  - resource: eval/README.md#first-real-model-run-2026-09-24-branch-hop-v0
    title: Extraction rate on a real model
---
Extraction runs in the background of `serve` and `mcp`, a few queued sections at a time. Re-extracting a corpus means indexing it and leaving `serve` running (or `mcp` under a host that has made at least one tool call) until nothing is pending.

A section whose answer is cached is not sent to the extraction model again. The embedding model is still called for its entities and relations, so Ollama must be running. The rest cost extraction time: hours for a corpus of hundreds of sections.

## When

- The index was rebuilt for a new schema version and `cache_version` is unchanged. The caches survive, so unchanged sections are not sent to the extraction model again.
- `.singularrag/index.db` was deleted, or the schema was rebuilt and `cache_version` changed too (or the store predates schema version 5). Nothing is cached, and every section goes to the model.
- A change walk or an edit re-indexed a document, and its sections wait in the queue.

A `cache_version` change on its own drops the caches and queues nothing, so it calls for no re-extraction.

## Steps

`<corpus>` is the absolute path of the corpus checkout. `singularrag` is the binary under test, on the path or given as `<repo>/target/release/singularrag`, where `<repo>` is this repository.

With a binary whose schema version differs from the stored one, step 1 rebuilds the index: entities, steps and retrieval history are dropped.

1. Index the corpus, so that its sections are queued.

   ```sh
   singularrag --repo <corpus> index
   ```

   It prints `scanned N · indexed N · unchanged N · skipped N · removed N · remaining N`, with `remaining 0` when it finished.

2. Check the models and the queue.

   ```sh
   singularrag --repo <corpus> doctor
   ```

   It prints five lines: `ollama: ok (<url>)`, each configured model (by default `qwen2.5:7b-instruct` and `nomic-embed-text`) as `pulled`, `embedding dimension: N` or `unknown`, and `pending: N sections · failed: N · last error: …`.

3. Start the background work and leave it running.

   ```sh
   singularrag --repo <corpus> serve --no-open
   ```

   It prints one address of the form `http://127.0.0.1:<port>/#token=<token>`.

4. From a second shell, repeat until nothing is pending.

   ```sh
   singularrag --repo <corpus> doctor
   ```

   It is drained when the last line starts `pending: 0 sections`. A failed count above 0 is sections that used all three attempts; they are not pending, and they are tried again only when queued again, as when their file is re-indexed with changed content.

5. Stop `serve` with Ctrl-C. The shell prompt returns.

The record in `eval/README.md` gives the cost on `qwen2.5:7b-instruct` with nothing cached: 243 sections in about two hours, at 1.5 to 1.9 sections a minute ("First real-model run"), and the 983 sections of the handbook in about three hours ("Tier two on the GitLab handbook").

## Checks

- The knowledge rows are there.

  ```sh
  sqlite3 <corpus>/.singularrag/index.db "SELECT (SELECT COUNT(*) FROM entities), (SELECT COUNT(*) FROM entities WHERE type = 'process'), (SELECT COUNT(*) FROM steps)"
  ```

  It prints three counts. The first is above 0, and so are the other two when the corpus describes processes. For a recorded corpus they are close to the record's, not equal: a model answers differently from run to run.

- The failed sections are the ones expected.

  ```sh
  sqlite3 <corpus>/.singularrag/index.db "SELECT f.path, s.name, q.last_error FROM extract_queue q JOIN symbols s ON s.id = q.symbol_id JOIN files f ON f.id = s.file_id WHERE q.attempts >= 3"
  ```

  It prints one line for each section in `doctor`'s failed count, and nothing when that count is 0.

- [Run the walks](run-the-walks.md) for that corpus.

## Related

- [Knowledge layer](../components/knowledge-layer.md): the queue and the ticks
- [Store](../components/store.md): the caches and what a rebuild drops
- [Indexer](../components/indexer.md): queues the sections
- [workspace.toml](../schemas/workspace-toml.md): the models and the Ollama address
- [CLI](../interfaces/cli.md): `index`, `doctor` and `serve`
- [Run the walks](run-the-walks.md): the check afterwards
