---
type: Runbook
title: Maintain the bundle
description: Adds, edits, promotes and demotes the concepts of this bundle, and says what each lint error asks for.
status: draft
sources:
  - resource: knowledge/lint.ts
    title: The rules, as they are enforced
  - resource: knowledge/gen-cli.ts
    title: The generator of the CLI reference
---
The bundle is the directory `knowledge/`: one Markdown file per concept, checked by `knowledge/lint.ts`. This runbook is the living statement of its rules. Where it and the lint differ, the lint is right and this text needs a fix.

A `draft` was written from the code and reviewed against it. A `stable` concept was also read against the code by a person, on the date in its `verified` entry, and fails the lint when a file it names changes after that. Only a person makes a concept `stable`; anyone, an agent included, may write a draft or set a concept back to `draft`.

## When

- Adding a concept, or editing one.
- Changing code that a `stable` concept names, or merging a branch that did.
- Changing a subcommand or a flag of the `singularrag` binary.
- The lint fails.

## Steps

Run every command from the root of this repository. The lint needs Bun and nothing else.

### Know the form of a concept

The type decides the directory and the headings, and the set of six is closed:

| `type` | Directory | Headings the lint requires |
|---|---|---|
| `Component` | `components/` | `## Responsibility`, `## Interface`, `## Depends on`, `## Invariants`, `## Related` |
| `Schema` | `schemas/` | `## Shape`, `## Written by / Read by`, `## Invariants`, `## Related` |
| `Interface` | `interfaces/` | `## Contract`, `## Example`, `## Related` |
| `Runbook` | `runbooks/` | `## When`, `## Steps`, `## Checks`, `## Related` |
| `Decision` | `decisions/` | `## Decision`, `## Context`, `## Alternatives set aside`, `## Consequences`, `## Related` |
| `Term` | `terms/` | `## Related` |

The frontmatter:

- `type`, `title`, `description` and `status` are required everywhere. `description` is one line of at most 160 characters, and the indexes are built from it. `status` is `draft`, `stable` or `deprecated`.
- `resource` is required for a Component, Schema, Interface or Decision: one path from the repository root, optionally with a `#fragment`, that says where to go to change the thing or where it was decided.
- `sources` is an optional list of `{ resource, title }` mappings: the other files, or web addresses, the text rests on.
- `verified` is a list of `{ by, at }` mappings, required for `stable`.
- `tags` is an optional list of strings. A tag that only one concept uses is a warning.
- `generated` belongs to `interfaces/cli.md` alone.

File names are kebab-case. Other concepts link to them, so a rename has to change every link. The body opens with one or two paragraphs that stand alone, and has no H1, because `title` is the H1. Links are inline and relative with the `.md` extension, as in `[Indexer](../components/indexer.md)`, and stay inside the bundle. The bundle holds Markdown only, apart from the lint, the generator and their tests at its root: no images, no `.mdx`, no presentation files. Code is named in backticks in the body and pointed at by `resource` or `sources`, never linked.

The text is declarative and in the present tense: the rule, then the reason, then the cost.

### Add a concept

1. Write the file in the directory of its type, with `status: draft`. Link it from at least one other concept.

2. Add one line at the top of the list in `knowledge/log.md`, of the form `- YYYY-MM-DD <what changed>`. The entries are newest first and their dates are real. The log records changes to the bundle, not to the code.

3. Regenerate the indexes.

   ```sh
   bun knowledge/lint.ts --fix
   ```

   It prints `wrote <directory>/index.md` for each index that changed, then the findings, then the count line. Never edit a directory's `index.md`; in the root `index.md`, only what stands above the `<!-- generated -->` line is hand-written.

4. Run the [checks](#checks).

### Edit a concept

Check every statement against the code, change the text, add a log line when what the concept says has changed, and run the lint. An agent that changes the text of a `stable` concept sets it back to `draft`, because a person has not read the new text. The lint does not notice this case: it compares dates with the files a concept names, not with the concept itself.

What the errors ask for:

| Code | Meaning |
|---|---|
| E1 | The frontmatter is missing or does not parse, a required key is absent or not a non-empty string, `status` is not one of the three, or `tags` is not a list of strings. |
| E2 | The type is not one of the six or does not match the directory, the file is outside the six directories, its name is not kebab-case, it is not Markdown, or it is a `log.md` or `index.md` where none belongs. |
| E3 | `description` is longer than 160 characters or has a line break. |
| E4 | A `stable` concept has no `verified` entry, an entry lacks `by` or an ISO date `at`, a date is more than a day ahead, or a hand-written concept carries `generated`. |
| E5 | `resource` is missing where the type needs it, `sources` has the wrong form, a path does not exist in the repository in that exact case, or it exists but git does not track it (`git add` it, or CI will not have it). |
| E6 | A link does not resolve in that exact case, or leaves the bundle. |
| E7 | A required heading is missing or has nothing under it, or the body has an H1. |
| E8 | An index differs from the generated one (run `--fix`), the root index lacks its one marker line, or a line of `log.md` has the wrong form or order. |
| E9 | A `stable` concept is stale: a file it names changed after its verification. |
| E10 | `interfaces/cli.md` differs from what the binary prints, or could not be generated. Only `--with-binary` checks it. |

Warnings, W1 to W8, do not fail the lint. W7 matters all the same: without git history, or in a shallow clone, E9 is not checked at all. `git fetch --unshallow` brings the history in.

### Promote a draft to stable

Only a person does this.

1. Trim `sources` first, as described under [the cost](#know-what-stable-costs).

2. Read the concept against its `resource` and every entry in `sources`, and correct it.

3. Set the status and add the entry, with the day of the reading:

   ```yaml
   status: stable
   verified:
     - { by: human:jonas, at: 2026-12-27 }
   ```

4. Run the lint.

The date must be on or after the day of the last commit to every path the concept names, the day being the one written in the commit's committer date. A path with a later commit day fails with E9, and so does one with uncommitted changes, which count as changed today. An `at` with a time of day is compared as an instant instead.

A sensible order is by how seldom the `resource`, or for a Term the `sources`, changes once trimmed: terms, decisions and schemas first, then interfaces, and components last. Terms are short to read but name busy files, so they gain most from trimming.

### Answer E9

The message names the concept, the path and the two dates. Re-read the concept against the change, correct it, and then do one of two things:

- a person adds a new `verified` entry with today's date;
- anyone sets `status: draft`.

An agent may only demote. It never writes a `verified` entry, not even when the change plainly leaves the text true.

### Know what stable costs

Every commit to a file stales every `stable` concept that names it, whatever the commit changed. A `#fragment` does not narrow that: it is cut off, and the whole file counts.

Counted on 2026-12-27 over the other 29 hand-written concepts, `crates/singularrag-core/src/engine.rs` is named by 12, `crates/singularrag-core/src/knowledge.rs` by 10, `crates/singularrag-core/src/index.rs` by 7 and `eval/README.md` by 5. If all 29 were `stable`, 23 of the 25 pull requests merged into `main` would each have made between 5 and 28 of them stale, and 14 of the 25 would have made 9 or more. A merge that only records a measurement in `eval/README.md` reaches 5.

So promote a few concepts at a time, and before promoting one, trim its `sources` to the files whose change would make its text false. A file cited only as background, such as the measurement record in `eval/README.md`, leaves `sources` and is named in the body in backticks.

### Merge a branch that touches stable concepts

The lint reads the committer date of the last commit to a path, and a merge can move it:

- A squash merge and a rebase merge write new commits, dated the day of the merge.
- A merge commit keeps the branch's dates for a file that only the branch changed. When both sides changed the file, the merge commit itself becomes the last commit to it, dated the day of the merge.

In the first case, and in the second when both sides changed the file, a concept verified before merge day is stale on `main` although its branch was green. Either re-verify it on merge day, in the same pull request, or use a merge commit when only one side changed the files it names. Which merge methods the repository allows is its owner's decision.

The opposite also happens: a branch's change, merged with a merge commit after a later verification on `main`, keeps its older date and reads as fresh. Re-read the `stable` concepts that name the files such a branch changed.

### Regenerate the CLI reference

After any change to a subcommand, a flag or its help text, build the binary and regenerate the page. Never edit `knowledge/interfaces/cli.md` by hand.

```sh
cargo build -p singularrag
```

It ends with a line starting ``Finished `dev` profile``. The UI is embedded in the binary, so `ui/dist` must have been built once.

```sh
bun knowledge/gen-cli.ts target/debug/singularrag
```

It prints `wrote <path>/knowledge/interfaces/cli.md`.

## Checks

- The lint, against the binary, as CI runs it.

  ```sh
  bun knowledge/lint.ts --check --with-binary target/debug/singularrag
  ```

  It prints one line per warning and per error, each with its code and file, then a line of the form `N concepts, 0 errors, 0 warnings`, and exits 1 if there is an error. `--check` never writes. Without `--with-binary` it adds the warning W8, that the CLI reference was not compared.

- The tests of the lint and the generator, after a change to either.

  ```sh
  bun test knowledge/
  ```

  It ends with `0 fail`.

- The site, after a change to the bundle or to `site/`. It reads the bundle in place, so a concept the lint accepts can still stop its build: a link to a page that does not exist, or a concept that no index lists.

  ```sh
  cd site && bun install --frozen-lockfile && bun run typecheck && bun test && bun run build
  ```

  The tests end with `0 fail` and the build ends with its list of routes. `bun run build` runs this lint in check mode first.

## Related

- [CLI](../interfaces/cli.md): the one generated concept
- [Run the walks](run-the-walks.md): the check on the program, as this is the check on its description
- [The person is the user](../decisions/the-person-is-the-user.md): a Decision, as an example of the form
- [Freshness](../terms/freshness.md): the index's own staleness, which is a different thing
