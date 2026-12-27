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

`<corpus>` is the absolute path of a checkout and `<repo>` the absolute path of this repository. `singularrag` is a binary built from the revision under test.

## When

- Before a release.
- After a change to ranking, extraction, the knowledge layer, or a query or grader the walks read.

## Steps

1. Confirm each corpus is at its pin and clean.

   ```sh
   git -C <corpus> rev-parse --short HEAD && git -C <corpus> status --porcelain
   ```

   It prints the pin (`0c2ed54` singularrag-pinned, `7cf88f9` handbook-corpus, `098e119` hono, `ec0ff50` umami) and nothing else.

2. Confirm that the two extracted corpora, singularrag-pinned and handbook-corpus, still hold their extraction.

   ```sh
   sqlite3 <corpus>/.singularrag/index.db "SELECT (SELECT COUNT(*) FROM entities), (SELECT COUNT(*) FROM steps)"
   ```

   It prints two non-zero counts, such as `3003|3595` for handbook-corpus. Zeros mean the corpus needs [re-extraction](re-extract-a-corpus.md) first.

3. Run the repository walks.

   ```sh
   singularrag --repo <corpus> walk --questions <repo>/eval/walks-repo.toml --budget 4096
   ```

   It prints a row per walk, then footers. The record at this setting is:

   ```text
   walks 1/3 locate
   walks 3/3 process
   walks 3/3 connection
   walks 3/3 change
   walks 10/12
   ```

4. Run the handbook walks.

   ```sh
   singularrag --repo <corpus> walk --questions <repo>/eval/walks-handbook.toml --budget 4096
   ```

   ```text
   walks 4/4 locate
   walks 4/4 process
   walks 4/4 connection
   walks 12/12
   ```

5. Run the hono walks.

   ```sh
   singularrag --repo <corpus> walk --questions <repo>/eval/walks-hono.toml --budget 4096
   ```

   ```text
   walks 1/4 locate
   walks 3/4 connection
   walks 4/4 change
   walks 8/12
   ```

6. Run the umami walks.

   ```sh
   singularrag --repo <corpus> walk --questions <repo>/eval/walks-umami.toml --budget 4096
   ```

   ```text
   walks 4/4 locate
   walks 4/4 connection
   walks 4/4 change
   walks 12/12
   ```

7. Repeat steps 3 to 6 with `--budget 2048`, and at both budgets with `--no-models`, which gives the seeds-off row. A seeds-on run needs Ollama with the configured models.

   ```sh
   singularrag --repo <corpus> walk --questions <repo>/eval/walks-repo.toml --budget 2048 --no-models
   ```

   It prints the same report; only locate walks can differ from the seeds-on run.

## Checks

- `git -C <corpus> status --porcelain` is still empty in every corpus.
- Compare each footer with the latest table for that file and setting under "Walks" in `eval/README.md`; the figures above are the 4096 seeds-on ones.
- No walk that passed in the record fails now. The command exits 0 either way, so read the rows. A failing row carries its reason.
- A locate walk that moves at 2048 with seeds on can depend on which entities the model extracted: the record notes one such walk on the handbook.

## Related

- [Walks](../components/walks.md): what each kind grades
- [Pin a corpus](pin-a-corpus.md): creating a checkout that is missing
- [Re-extract a corpus](re-extract-a-corpus.md): refilling the knowledge rows
- [The person is the user](../decisions/the-person-is-the-user.md): the gate these runs serve
