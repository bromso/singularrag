---
type: Runbook
title: Pin a corpus
description: Creates a checkout at a fixed commit, checks the gold keys against its index and writes a walk or eval file for it.
status: draft
tags: [walks]
sources:
  - resource: eval/README.md#walks
    title: The corpus recipe
  - resource: eval/walks-umami.toml
    title: A walk file header with its pin
  - resource: crates/singularrag/src/walk.rs
    title: What a change walk requires of the checkout
---
A question file is only repeatable against a corpus that does not move. The corpus is a git checkout of its own, outside this repository, held at one commit that the file's header names.

`<corpus>` is its absolute path and `<sha>` the commit.

## When

- Adding a walk file or a tier-one question file over a new corpus.
- Recreating a missing checkout: hono at `098e119`, umami at `ec0ff50` (`ec0ff50388c264ed8ce46f00967e92f7e71476ae`), singularrag-pinned at `0c2ed54` (the `corpus` branch of a clone of this repository) or handbook-corpus at `7cf88f9` (the GitLab handbook's `people-group` directory committed to a repository of its own).

## Steps

1. Clone outside this repository.

   ```sh
   git clone <source> <corpus>
   ```

   It prints `Cloning into '<corpus>'...` and ends without an error.

2. Check out the pin.

   ```sh
   git -C <corpus> checkout <sha>
   ```

   It prints `HEAD is now at …` with the short hash.

3. Keep the index directory out of git's view.

   ```sh
   echo ".singularrag/" >> <corpus>/.git/info/exclude
   ```

   It prints nothing.

4. Index. A corpus with process walks or entity starts also needs [extraction](re-extract-a-corpus.md).

   ```sh
   singularrag --repo <corpus> index
   ```

   It prints `scanned N · indexed N · unchanged N · skipped N · removed N · remaining 0`.

5. Confirm every `gold` and every symbol `from` against the index.

   ```sh
   sqlite3 <corpus>/.singularrag/index.db "SELECT f.path || '::' || s.name FROM symbols s JOIN files f ON f.id = s.file_id WHERE f.path = '<path>'"
   ```

   It prints the keys of that file; copy them as printed.

6. Write the file under `eval/`, with a header comment that names the checkout, the commit, whether it is extracted and the command that runs it. Never edit an id that has been run; add a new one.

7. For each change walk, make the edit in the checkout, mark any new file, and save the diff as a patch.

   ```sh
   git -C <corpus> add -N . && git -C <corpus> diff > <repo>/eval/patches/<name>.patch
   ```

   It prints nothing. A patch must not add a path the corpus ignores, or the revert cannot see it.

8. Restore the checkout, naming the paths the edit touched.

   ```sh
   git -C <corpus> reset -q && git -C <corpus> checkout -- <changed paths>
   ```

   It prints nothing. Delete any file the edit created.

## Checks

- `git -C <corpus> status --porcelain` prints nothing.
- Every gold key appears in the query of step 5.
- A run of the file with `singularrag --repo <corpus> walk --questions <file>` reports no refused change walk and no `not found` start.

## Related

- [Walks](../components/walks.md): the file format and the graders
- [Run the walks](run-the-walks.md): running the pinned corpora
- [Re-extract a corpus](re-extract-a-corpus.md): filling the knowledge rows
- [Indexer](../components/indexer.md): which files the index holds
- [Index tables](../schemas/index-tables.md): `files` and `symbols`
