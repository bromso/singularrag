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

Two of the four walk corpora can be checked out again at their pin. The other two were built locally and cannot be recreated to the same hash.

## When

- Adding a walk file or a tier-one question file over a new corpus.
- Recreating a missing checkout: hono, the TypeScript web framework, at `098e119`, or umami, the analytics app, at `ec0ff50` (`ec0ff50388c264ed8ce46f00967e92f7e71476ae`), each from its upstream repository.
- Rebuilding singularrag-pinned (`0c2ed54`, a commit that is not in this repository) or handbook-corpus (`7cf88f9`). A rebuild gets a new hash, and the walk file header must then take it.

## Steps

The placeholders:

- `<corpus>`: the absolute path of the checkout, outside this repository.
- `<source>`: the URL or path to clone the corpus from.
- `<sha>`: the commit to pin.
- `<repo>`: the absolute path of this repository.
- `<path>`: a file inside the corpus, relative to its root.
- `<name>`: a name for the patch file.
- `<walks>`: the question file written in step 6.

`singularrag` is the binary under test, on the path or given as `<repo>/target/release/singularrag`.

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

   For singularrag-pinned or handbook-corpus, replace steps 1 and 2: create the directory, build the tree in it as `eval/README.md` records it, then commit it.

   ```sh
   mkdir -p <corpus>
   ```

   It prints nothing. The tree for singularrag-pinned is the "Recipe" under "First real-model run", run from `<repo>` with `<corpus>` for its `<dir>`, up to the two copied files. The tree for handbook-corpus is the GitLab handbook's `people-group` directory, described under "Tier two on the GitLab handbook".

   ```sh
   git -C <corpus> init -q && git -C <corpus> add -A && git -C <corpus> commit -qm corpus && git -C <corpus> rev-parse --short HEAD
   ```

   It prints the new pin.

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

6. Write the file under `eval/`, with a header comment that names the checkout, the commit, whether it is extracted and the command that runs it. Never edit an id that has been run; add a new one. The file is done when a run of it reads it without an error.

7. For each change walk, start from a clean checkout, make the edit in it, and save the diff as a patch. On an extracted corpus, edit code only: a patched document loses its extraction when it is re-indexed, which makes later walks depend on the order they ran in. A patch must not add a path the corpus ignores, or the revert cannot see it.

   ```sh
   git -C <corpus> add -N . && git -C <corpus> diff HEAD > <repo>/eval/patches/<name>.patch && grep '^diff --git' <repo>/eval/patches/<name>.patch
   ```

   It prints one `diff --git` line for each file the edit changed, added or deleted. In the walk file, name the patch relative to that file: `patch = "patches/<name>.patch"`.

8. Restore the checkout. This discards every uncommitted change and deletes every untracked file that is not ignored, so run it only in the corpus, after the patch is saved.

   ```sh
   git -C <corpus> reset -q && git -C <corpus> checkout -- . && git -C <corpus> clean -fd
   ```

   It prints `Removing <file>` for each file the edit added, or one `Removing <dir>/` for a new directory whatever it holds, and nothing otherwise. The excluded `.singularrag/` stays.

## Checks

- `git -C <corpus> status --porcelain` prints nothing.
- Every gold key appears in the query of step 5.
- A run of the file with `singularrag --repo <corpus> walk --questions <walks>` reports no refused change walk and no `not found` start.

## Related

- [Walks](../components/walks.md): the file format and the graders
- [Run the walks](run-the-walks.md): running the pinned corpora
- [Re-extract a corpus](re-extract-a-corpus.md): filling the knowledge rows
- [Indexer](../components/indexer.md): which files the index holds
- [Index tables](../schemas/index-tables.md): `files` and `symbols`
