---
type: Runbook
title: Run the walks
description: Runs the four walk files against their pinned corpora and compares the footers with the recorded tables.
status: draft
tags: [walks]
sources:
  - resource: eval/README.md#walks
    title: Recipe and recorded results
  - resource: crates/singularrag/src/main.rs
    title: The walk command and its flags
  - resource: crates/singularrag/src/walk.rs
    title: The report
---
The walks are the check that the views still reach the answers they reached before. A run takes four corpus checkouts, outside this repository, and this repository's walk files.

The [CLI reference](../interfaces/cli.md) lists the flags of `singularrag walk`.

## When

- Before a release.
- After a change to ranking, extraction, the knowledge layer, or a query or grader the walks read.

## Steps

`<repo>` is the absolute path of this repository and `<corpus>` the absolute path of the checkout the step names. The record keeps the checkouts, relative to the root of the main checkout, at `../singularrag-pinned`, `../handbook-corpus` and `../hono`, and at `~/Sites/umami-corpus`.

Two things here change a corpus. A binary whose schema version differs from a corpus's index rebuilds that index on first open, which drops entities, steps and retrieval history. Change walks write to the checkout and revert with `git checkout` and `git clean -fd`, so run them only on these pinned clones.

1. Build the binary under test. The UI is embedded in it, so it is built first.

   ```sh
   cd <repo>/ui && bun install && bun run build && cd <repo> && cargo build --release
   ```

   It prints `built 3 files into ui/dist` and ends with a line starting ``Finished `release` profile``.

2. Confirm each of the four corpora is at its pin and clean.

   ```sh
   git -C <corpus> rev-parse --short HEAD && git -C <corpus> status --porcelain
   ```

   It prints the pin (`0c2ed54` singularrag-pinned, `7cf88f9` handbook-corpus, `098e119` hono, `ec0ff50` umami) and nothing else.

3. For singularrag-pinned and handbook-corpus, the two extracted corpora, compare the stored schema version with the one the binary carries. The first command only reads.

   ```sh
   sqlite3 <corpus>/.singularrag/index.db "SELECT value FROM meta WHERE key='schema_version'"
   ```

   ```sh
   grep 'pub const SCHEMA_VERSION' <repo>/crates/singularrag-core/src/store/schema.rs
   ```

   The first prints a number and the second the line that defines the constant, such as `pub const SCHEMA_VERSION: i64 = 8;`. If the numbers differ, stop and back up the index before going on, because step 4 rebuilds it and the corpus then has to be [re-extracted](re-extract-a-corpus.md).

   ```sh
   sqlite3 <corpus>/.singularrag/index.db ".backup '<backup>'"
   ```

   It prints nothing; `<backup>` is the path of a new file outside the corpus.

4. Open the same two corpora with the binary under test.

   ```sh
   <repo>/target/release/singularrag --repo <corpus> doctor
   ```

   It prints `ollama: ok (<url>)`, both models as `pulled`, the embedding dimension and a line starting `pending: 0 sections`; failed sections may be above 0. With Ollama down a seeds-on run silently becomes a seeds-off one, because `walk` discards the map text that would say `models: unavailable`.

5. Confirm that the same two corpora still hold their extraction, after step 4 has opened them.

   ```sh
   sqlite3 <corpus>/.singularrag/index.db "SELECT (SELECT COUNT(*) FROM entities), (SELECT COUNT(*) FROM steps)"
   ```

   It prints two non-zero counts, such as `3003|3595` for handbook-corpus. Zeros mean the corpus needs [re-extraction](re-extract-a-corpus.md) first.

6. Run the repository walks.

   ```sh
   <repo>/target/release/singularrag --repo <corpus> walk --questions <repo>/eval/walks-repo.toml --budget 4096
   ```

   It prints a row per walk, then footers. The record at this setting is:

   ```text
   walks 1/3 locate
   walks 3/3 process
   walks 3/3 connection
   walks 3/3 change
   walks 10/12
   ```

7. Run the handbook walks.

   ```sh
   <repo>/target/release/singularrag --repo <corpus> walk --questions <repo>/eval/walks-handbook.toml --budget 4096
   ```

   It prints a row per walk and ends:

   ```text
   walks 4/4 locate
   walks 4/4 process
   walks 4/4 connection
   walks 12/12
   ```

8. Run the hono walks.

   ```sh
   <repo>/target/release/singularrag --repo <corpus> walk --questions <repo>/eval/walks-hono.toml --budget 4096
   ```

   It prints a row per walk and ends:

   ```text
   walks 1/4 locate
   walks 3/4 connection
   walks 4/4 change
   walks 8/12
   ```

9. Run the umami walks.

   ```sh
   <repo>/target/release/singularrag --repo <corpus> walk --questions <repo>/eval/walks-umami.toml --budget 4096
   ```

   It prints a row per walk and ends:

   ```text
   walks 4/4 locate
   walks 4/4 connection
   walks 4/4 change
   walks 12/12
   ```

10. Repeat steps 6 to 9 with `--budget 2048`, and at both budgets with `--no-models`, which gives the seeds-off row.

    ```sh
    <repo>/target/release/singularrag --repo <corpus> walk --questions <repo>/eval/walks-repo.toml --budget 2048 --no-models
    ```

    It prints the same report; only locate walks can differ from the seeds-on run.

## Checks

- `git -C <corpus> status --porcelain` is still empty in every corpus.
- Compare each footer with the latest table for that file and setting under "Walks" in `eval/README.md`; the figures above are the 4096 seeds-on ones.
- No walk that passed in the record fails now. The command exits 0 either way, so read the rows. A failing row carries its reason.
- A locate walk that moves at 2048 with seeds on can depend on which entities the model extracted: the record notes one such walk on the handbook.

## Related

- [Walks](../components/walks.md): what each kind grades
- [CLI](../interfaces/cli.md): `walk` and `doctor`
- [Pin a corpus](pin-a-corpus.md): creating a checkout that is missing
- [Re-extract a corpus](re-extract-a-corpus.md): refilling the knowledge rows
- [The person is the user](../decisions/the-person-is-the-user.md): the gate these runs serve
- [Maintain the bundle](maintain-the-bundle.md): how to change this page when the record moves
