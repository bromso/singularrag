# OKF knowledge bundle Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A conformant OKF bundle at `knowledge/` that is the truth about singularrag for a person and for agents changing it: six typed directories, a Bun lint that fails CI on non-conformance and on concepts the code has outrun, generated indexes and a generated CLI reference, and the first wave of twenty-six concepts.

**Architecture:** `knowledge/lint.ts` is one Bun script exposing `lint(bundleDir, repoRoot, opts)` that returns findings and the index files it would write; `--fix` writes them, `--check` fails on drift, `--with-binary` compares the generated CLI reference. `knowledge/gen-cli.ts` builds `interfaces/cli.md` from the binary's `--help`. Both are tested with `bun test` against a conformant fixture bundle copied to a temp dir and mutated per failure class. Concepts are hand-written Markdown with the frontmatter and headings the lint enforces, written `draft` and promoted to `stable` only by Jonas after reading them against the code.

**Tech Stack:** Bun 1.4 (`Bun.YAML`, `Bun.Glob`, `Bun.spawnSync`, `bun:test`), TypeScript, git, GitHub Actions. No new Rust, no new npm dependency.

**Spec:** `docs/plans/2026-10-30-okf-bundle-design.md`

## Global Constraints

- Branch `okf-v0` from `main` f0400e8, worktree `/Users/jonasbroms/Sites/singularrag/.claude/worktrees/ui-v0`; run every command there. The Bash guard rejects any command containing the substring `eval`: refer to that directory as `e*/`.
- Bundle root is `knowledge/` at the repository root; concept directories are exactly `components`, `schemas`, `interfaces`, `runbooks`, `decisions`, `terms`; `type` values are exactly `Component`, `Schema`, `Interface`, `Runbook`, `Decision`, `Term`, and directory and type must agree. The lint ignores `knowledge/__fixtures__/` and `node_modules/`.
- Frontmatter: `type`, `title`, `description` (one sentence, under 160 characters, no newline), `status` (`draft | stable | deprecated`) required; `verified` (list of `{by, at: YYYY-MM-DD}`) required when `stable` unless the concept carries `generated`; `resource` required for Component, Schema, Interface, Decision; `sources` entries are `{resource, title?}`; `tags` free; `generated: {by: process:<name>, at}` only on generated concepts.
- Body: no H1; the type's required headings exactly as in spec §4 (`## Responsibility`, `## Interface`, `## Depends on`, `## Invariants`, `## Related` for Component; `## Shape`, `## Written by / Read by`, `## Invariants`, `## Related` for Schema; `## Contract`, `## Example`, `## Related` for Interface; `## When`, `## Steps`, `## Checks`, `## Related` for Runbook; `## Decision`, `## Context`, `## Alternatives set aside`, `## Consequences`, `## Related` for Decision; `## Related` for Term).
- Links between concepts are relative Markdown links ending in `.md`; code is named in backticks, pointed at by `resource`/`sources` (repo-relative paths), never linked in a body.
- `index.md` files are generated (`* [Title](file.md) - description`, sorted by title); the root keeps a hand-written header above `<!-- generated -->` and declares `okf_version: "0.2"`. `log.md` lines are `- YYYY-MM-DD <text>`, newest first.
- Staleness: a `stable`, non-generated concept is stale when `git log -1 --format=%cI -- <path>` of its `resource` or any repo-path source is later than its newest `verified.at`; stale is an error; `draft` and `deprecated` are exempt.
- Every first-wave concept is committed `status: draft`; only Jonas promotes. Tone: declarative present tense, rule then reason then cost, no session history. Jonas's personal vault is never named as a corpus.
- Commit with `git add -A <paths>`; every commit message ends with `Co-Authored-By: Claude Fable 5.1 <noreply@anthropic.com>`. Gate for lint tasks: `bun test knowledge/ && bun knowledge/lint.ts --check`; the Rust/UI gates are untouched by this plan except the CI job in Task 6.

## Review Focus

1. A concept whose `verified.at` is the same calendar day as the last commit to its `resource`: the lint must compare instants, not dates, and treat a same-day later commit as stale (Task 4 test `a_same_day_later_commit_is_stale`).
2. A fixture or scratch `.md` under `knowledge/__fixtures__/`: never counted as a concept, never indexed (Task 1 test `fixtures_are_not_concepts`).
3. A link with a `#fragment` or a `./` prefix: resolved against the file's directory, fragment ignored; an absolute `/knowledge/...` link is an error (Task 2 test `links_with_fragments_and_dot_prefixes_resolve`).
4. `--fix` run twice: the second run writes nothing and `--check` passes (Task 3 test `fix_is_idempotent`).
5. The binary absent in `--with-binary` mode (CI before a build, a developer without a build): a clear error naming the path, not a crash or a silent skip (Task 5 test `a_missing_binary_is_an_error_not_a_skip`).

---

### Task 1: The lint's core: parse, structure, types, headings

**Files:**
- Create: `knowledge/lint.ts`, `knowledge/lint.test.ts`
- Create: `knowledge/__fixtures__/conformant/` (the mini bundle below)
- Modify: `docs/plans/2026-10-30-okf-bundle-design.md` (§1 tree and §6 command: `Bun.YAML`, no `package.json`)

**Interfaces:**
- Produces: `export type Finding = { code: string; file: string; message: string }`; `export type Concept = { file: string; dir: string; fm: Record<string, unknown>; body: string; headings: string[]; links: string[] }`; `export type LintResult = { errors: Finding[]; warnings: Finding[]; indexes: Map<string, string>; concepts: Concept[] }`; `export async function lint(bundleDir: string, repoRoot: string, opts?: LintOptions): Promise<LintResult>`; `export type LintOptions = { now?: Date; gitDate?: (repoPath: string) => Promise<string | null>; binary?: string }`; constants `TYPES`, `DIRS`, `TYPE_HEADINGS`.

- [ ] **Step 1: Write the conformant fixture.** Six concepts, one per type, a `src/engine.rs` file for resources to point at, a root index with header, and a log. Create these files under `knowledge/__fixtures__/conformant/`:

`src/engine.rs`:
```rust
pub fn run() {}
```

`knowledge/index.md`:
```markdown
---
okf_version: "0.2"
---
# Fixture bundle

A six-concept bundle used by the lint's tests.

<!-- generated -->
```

`knowledge/log.md`:
```markdown
# Log

- 2026-10-30 created the fixture bundle
```

`knowledge/components/engine.md`:
```markdown
---
type: Component
title: Engine
description: Runs the fixture
status: stable
verified:
  - { by: human:jonas, at: 2026-10-30 }
resource: src/engine.rs
tags: [fixture, engine]
---

The engine runs the fixture. It exists so the lint has a Component to check.

## Responsibility

Run.

## Interface

`run()`.

## Depends on

Nothing.

## Invariants

It returns.

## Related

- [Run shape](../schemas/run-shape.md)
- [Engine run](../interfaces/engine-run.md)
- [Run it](../runbooks/run-it.md)
- [Engine in Rust](../decisions/engine-in-rust.md)
- [Run](../terms/run.md)
```

`knowledge/schemas/run-shape.md` (`type: Schema`, `title: Run shape`, `description: The shape of a run`, `status: draft`, `resource: src/engine.rs`, body paragraph, headings `## Shape`, `## Written by / Read by`, `## Invariants`, `## Related` with a link to `../components/engine.md`).

`knowledge/interfaces/engine-run.md` (`type: Interface`, `title: Engine run`, `description: Calling the engine`, `status: draft`, `resource: src/engine.rs`, headings `## Contract`, `## Example`, `## Related` linking `../components/engine.md`).

`knowledge/runbooks/run-it.md` (`type: Runbook`, `title: Run it`, `description: How to run the fixture`, `status: draft`, no resource, headings `## When`, `## Steps`, `## Checks`, `## Related` linking `../components/engine.md`).

`knowledge/decisions/engine-in-rust.md` (`type: Decision`, `title: Engine in Rust`, `description: The engine is written in Rust`, `status: draft`, `resource: src/engine.rs`, headings `## Decision`, `## Context`, `## Alternatives set aside`, `## Consequences`, `## Related` linking `../components/engine.md`, `tags: [engine]`).

`knowledge/terms/run.md` (`type: Term`, `title: Run`, `description: One execution of the engine`, `status: draft`, a definition paragraph, `## Related` linking `../components/engine.md`).

Each directory also gets its generated `index.md` in Task 3; leave them out now (Task 1 does not check indexes).

- [ ] **Step 2: Write the failing tests** in `knowledge/lint.test.ts`:

```ts
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { cpSync, mkdtempSync, rmSync, writeFileSync, readFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { lint, TYPES, DIRS } from "./lint";

const FIXTURE = join(import.meta.dir, "__fixtures__", "conformant");
let root: string;
let bundle: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "okf-"));
  cpSync(FIXTURE, root, { recursive: true });
  bundle = join(root, "knowledge");
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const noGit = async () => null;
const run = (opts = {}) => lint(bundle, root, { gitDate: noGit, now: new Date("2026-10-30T12:00:00Z"), ...opts });
const codes = (r: { errors: { code: string }[] }) => r.errors.map((e) => e.code).sort();
const edit = (rel: string, f: (s: string) => string) => {
  const p = join(bundle, rel);
  writeFileSync(p, f(readFileSync(p, "utf8")));
};

describe("structure", () => {
  test("the conformant fixture has no errors", async () => {
    const r = await run();
    expect(r.errors).toEqual([]);
    expect(r.concepts.map((c) => c.file).sort()).toEqual([
      "components/engine.md", "decisions/engine-in-rust.md", "interfaces/engine-run.md",
      "runbooks/run-it.md", "schemas/run-shape.md", "terms/run.md",
    ]);
  });

  test("the six types and six directories are closed sets", () => {
    expect(TYPES).toEqual(["Component", "Schema", "Interface", "Runbook", "Decision", "Term"]);
    expect(DIRS).toEqual(["components", "schemas", "interfaces", "runbooks", "decisions", "terms"]);
  });

  test("missing frontmatter or a required key is E1", async () => {
    edit("terms/run.md", (s) => s.replace(/^---\n[\s\S]*?\n---\n/, ""));
    edit("runbooks/run-it.md", (s) => s.replace("description: How to run the fixture\n", ""));
    const r = await run();
    expect(codes(r)).toEqual(["E1", "E1"]);
    expect(r.errors.map((e) => e.file).sort()).toEqual(["runbooks/run-it.md", "terms/run.md"]);
  });

  test("a type outside the set, a type in the wrong directory, and a concept outside the directories are E2", async () => {
    edit("terms/run.md", (s) => s.replace("type: Term", "type: Glossary"));
    edit("schemas/run-shape.md", (s) => s.replace("type: Schema", "type: Component"));
    writeFileSync(join(bundle, "stray.md"), "---\ntype: Term\ntitle: Stray\ndescription: A stray\nstatus: draft\n---\n\nStray.\n\n## Related\n");
    const r = await run();
    expect(codes(r)).toEqual(["E2", "E2", "E2"]);
  });

  test("a long or multi-line description is E3", async () => {
    edit("terms/run.md", (s) => s.replace("description: One execution of the engine", `description: ${"x".repeat(161)}`));
    edit("runbooks/run-it.md", (s) => s.replace("description: How to run the fixture", "description: |\n  two\n  lines"));
    expect(codes(await run())).toEqual(["E3", "E3"]);
  });

  test("a stable concept without verified, or a malformed verified entry, is E4", async () => {
    edit("components/engine.md", (s) => s.replace(/verified:\n  - \{ by: human:jonas, at: 2026-10-30 \}\n/, ""));
    edit("terms/run.md", (s) => s.replace("status: draft", "status: stable\nverified:\n  - { by: human:jonas }"));
    expect(codes(await run())).toEqual(["E4", "E4"]);
  });

  test("a generated stable concept needs no verified", async () => {
    edit("terms/run.md", (s) => s.replace("status: draft", "status: stable\ngenerated: { by: process:test, at: 2026-10-30T00:00:00Z }"));
    expect((await run()).errors).toEqual([]);
  });

  test("a missing required heading is E7 and an H1 in the body is E7", async () => {
    edit("components/engine.md", (s) => s.replace("## Invariants\n\nIt returns.\n\n", ""));
    edit("terms/run.md", (s) => s.replace("The definition", "# Run\n\nThe definition"));
    const r = await run();
    expect(codes(r)).toEqual(["E7", "E7"]);
    expect(r.errors.find((e) => e.file === "components/engine.md")!.message).toContain("## Invariants");
  });

  test("fixtures_are_not_concepts", async () => {
    mkdirSync(join(bundle, "__fixtures__", "x"), { recursive: true });
    writeFileSync(join(bundle, "__fixtures__", "x", "bad.md"), "no frontmatter");
    expect((await run()).errors).toEqual([]);
  });
});
```
(The Term fixture's body must contain the words "The definition" for the H1 test: write `terms/run.md`'s paragraph as `The definition of a run: one execution of the engine.`)

- [ ] **Step 3: Run**: `bun test knowledge/` — Expected: FAIL (cannot resolve `./lint`).

- [ ] **Step 4: Implement `knowledge/lint.ts`** (the core; Tasks 2–5 extend the marked places):

```ts
#!/usr/bin/env bun
// The knowledge bundle's lint (design §6): conformance errors, warnings, generated indexes.
// Run: bun knowledge/lint.ts [--fix] [--check] [--with-binary <path>]

import { readFileSync, existsSync, writeFileSync, statSync } from "node:fs";
import { join, dirname, relative, resolve, posix } from "node:path";

export type Finding = { code: string; file: string; message: string };
export type Concept = {
  file: string; // bundle-relative, posix
  dir: string; // first path segment
  fm: Record<string, unknown>;
  body: string;
  headings: string[]; // "## X" lines, verbatim
  links: string[]; // relative link targets as written
};
export type LintResult = { errors: Finding[]; warnings: Finding[]; indexes: Map<string, string>; concepts: Concept[] };
export type LintOptions = {
  now?: Date;
  /** ISO instant of the last commit touching a repo-relative path, or null when unknown. */
  gitDate?: (repoPath: string) => Promise<string | null>;
  binary?: string;
};

export const TYPES = ["Component", "Schema", "Interface", "Runbook", "Decision", "Term"] as const;
export const DIRS = ["components", "schemas", "interfaces", "runbooks", "decisions", "terms"] as const;
export const DIR_OF_TYPE: Record<string, string> = Object.fromEntries(TYPES.map((t, i) => [t, DIRS[i]]));
export const TYPE_HEADINGS: Record<string, string[]> = {
  Component: ["## Responsibility", "## Interface", "## Depends on", "## Invariants", "## Related"],
  Schema: ["## Shape", "## Written by / Read by", "## Invariants", "## Related"],
  Interface: ["## Contract", "## Example", "## Related"],
  Runbook: ["## When", "## Steps", "## Checks", "## Related"],
  Decision: ["## Decision", "## Context", "## Alternatives set aside", "## Consequences", "## Related"],
  Term: ["## Related"],
};
const NEEDS_RESOURCE = new Set(["Component", "Schema", "Interface", "Decision"]);
const STATUSES = new Set(["draft", "stable", "deprecated"]);
const RESERVED = new Set(["index.md", "log.md"]);
const IGNORED_DIRS = new Set(["__fixtures__", "node_modules"]);
export const DESCRIPTION_MAX = 160;

/** Every bundle-relative .md path except reserved names and ignored trees, sorted. */
export function conceptFiles(bundleDir: string): string[] {
  const out: string[] = [];
  for (const p of new Bun.Glob("**/*.md").scanSync({ cwd: bundleDir, dot: false })) {
    const posixPath = p.split("\\").join("/");
    const parts = posixPath.split("/");
    if (parts.some((s) => IGNORED_DIRS.has(s))) continue;
    if (RESERVED.has(parts[parts.length - 1])) continue;
    out.push(posixPath);
  }
  return out.sort();
}

export function splitFrontmatter(text: string): { fm: Record<string, unknown> | null; body: string; error?: string } {
  if (!text.startsWith("---\n")) return { fm: null, body: text, error: "no frontmatter block" };
  const end = text.indexOf("\n---\n", 4);
  if (end < 0) return { fm: null, body: text, error: "unterminated frontmatter block" };
  const raw = text.slice(4, end);
  try {
    const fm = Bun.YAML.parse(raw);
    if (fm === null || typeof fm !== "object" || Array.isArray(fm)) return { fm: null, body: text.slice(end + 5), error: "frontmatter is not a mapping" };
    return { fm: fm as Record<string, unknown>, body: text.slice(end + 5) };
  } catch (e) {
    return { fm: null, body: text, error: `frontmatter does not parse: ${(e as Error).message}` };
  }
}

const LINK_RE = /\[[^\]]*\]\(([^)\s]+)\)/g;

export function readConcept(bundleDir: string, file: string): { concept: Concept | null; error?: Finding } {
  const text = readFileSync(join(bundleDir, file), "utf8");
  const { fm, body, error } = splitFrontmatter(text);
  if (!fm) return { concept: null, error: { code: "E1", file, message: error! } };
  const headings = body.split("\n").filter((l) => l.startsWith("## ")).map((l) => l.trimEnd());
  const links: string[] = [];
  for (const m of body.matchAll(LINK_RE)) {
    const t = m[1];
    if (/^[a-z]+:/i.test(t)) continue; // URLs are not concept links
    links.push(t);
  }
  return { concept: { file, dir: file.split("/")[0], fm, body, headings, links } };
}

const isDate = (s: unknown) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}(T[\d:.]+(Z|[+-]\d{2}:\d{2}))?$/.test(s);

function checkStructure(c: Concept, errors: Finding[]) {
  const f = (code: string, message: string) => errors.push({ code, file: c.file, message });
  for (const k of ["type", "title", "description", "status"]) {
    if (c.fm[k] === undefined || c.fm[k] === null || c.fm[k] === "") f("E1", `missing required key \`${k}\``);
  }
  const type = String(c.fm.type ?? "");
  if (c.fm.type !== undefined) {
    if (!(TYPES as readonly string[]).includes(type)) f("E2", `type \`${type}\` is not one of ${TYPES.join(", ")}`);
    else if (!(DIRS as readonly string[]).includes(c.dir)) f("E2", `concept outside the six directories (in \`${c.dir || "."}\`)`);
    else if (DIR_OF_TYPE[type] !== c.dir) f("E2", `type \`${type}\` belongs in \`${DIR_OF_TYPE[type]}/\`, not \`${c.dir}/\``);
  }
  const d = c.fm.description;
  if (typeof d === "string" && (d.includes("\n") || d.length > DESCRIPTION_MAX)) f("E3", `description must be one line under ${DESCRIPTION_MAX} characters`);
  const status = String(c.fm.status ?? "");
  if (c.fm.status !== undefined && !STATUSES.has(status)) f("E1", `status \`${status}\` is not draft, stable or deprecated`);
  const generated = c.fm.generated !== undefined;
  const verified = c.fm.verified;
  if (status === "stable" && !generated && (verified === undefined || (Array.isArray(verified) && verified.length === 0))) {
    f("E4", "a stable concept needs at least one verified entry");
  }
  if (verified !== undefined) {
    const list = Array.isArray(verified) ? verified : [verified];
    for (const v of list) {
      const ok = v && typeof v === "object" && typeof (v as any).by === "string" && isDate((v as any).at);
      if (!ok) f("E4", "each verified entry needs `by` and an ISO date `at`");
    }
  }
  if (NEEDS_RESOURCE.has(type) && typeof c.fm.resource !== "string") f("E5", `a ${type} needs a \`resource\` path`);
  const required = TYPE_HEADINGS[type] ?? [];
  for (const h of required) if (!c.headings.includes(h)) f("E7", `missing heading \`${h}\``);
  if (c.body.split("\n").some((l) => /^# /.test(l))) f("E7", "no H1 in the body; `title` is the H1");
}

export async function lint(bundleDir: string, repoRoot: string, opts: LintOptions = {}): Promise<LintResult> {
  const errors: Finding[] = [];
  const warnings: Finding[] = [];
  const concepts: Concept[] = [];
  for (const file of conceptFiles(bundleDir)) {
    const { concept, error } = readConcept(bundleDir, file);
    if (error) errors.push(error);
    if (concept) {
      concepts.push(concept);
      checkStructure(concept, errors);
    }
  }
  // Task 2: paths and links; Task 3: indexes and log; Task 4: staleness; Task 5: generated CLI reference.
  const indexes = new Map<string, string>();
  return { errors, warnings, indexes, concepts };
}

function parseArgs(argv: string[]) {
  const o = { fix: false, check: false, binary: undefined as string | undefined };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--fix") o.fix = true;
    else if (argv[i] === "--check") o.check = true;
    else if (argv[i] === "--with-binary") o.binary = argv[++i];
    else throw new Error(`unknown argument ${argv[i]}`);
  }
  return o;
}

if (import.meta.main) {
  const args = parseArgs(process.argv.slice(2));
  const bundleDir = import.meta.dir;
  const repoRoot = resolve(bundleDir, "..");
  const r = await lint(bundleDir, repoRoot, { binary: args.binary });
  for (const w of r.warnings) console.log(`warning ${w.code} ${w.file}: ${w.message}`);
  for (const e of r.errors) console.log(`error ${e.code} ${e.file}: ${e.message}`);
  console.log(`${r.concepts.length} concepts, ${r.errors.length} errors, ${r.warnings.length} warnings`);
  process.exit(r.errors.length ? 1 : 0);
}
```

- [ ] **Step 5: Run**: `bun test knowledge/` — Expected: all Task 1 tests PASS. If `Bun.YAML` is reported undefined, the Bun on the machine is older than 1.4; stop and report (the design assumed 1.4.2, which this machine has).

- [ ] **Step 6: Amend the design** (`docs/plans/2026-10-30-okf-bundle-design.md`): in §1 remove the `package.json` line and the "bun install --cwd knowledge" mention; in §6 replace "One dependency, `yaml`, declared in `knowledge/package.json`" with "No dependencies: frontmatter is parsed with `Bun.YAML` (Bun 1.4)"; in §6 CI drop the `bun install --cwd knowledge` step. Add a dated amendment line under §6: `*Amended 2026-10-30 (plan).* Bun 1.4 parses YAML natively; the lint has no package.json.`

- [ ] **Step 7: Commit**

```bash
git add -A knowledge/lint.ts knowledge/lint.test.ts knowledge/__fixtures__ docs/plans/2026-10-30-okf-bundle-design.md
git commit -m "feat(knowledge): the bundle lint: frontmatter, closed types, headings, with a fixture bundle

Co-Authored-By: Claude Fable 5.1 <noreply@anthropic.com>"
```

---

### Task 2: Paths, links and the warnings

**Files:**
- Modify: `knowledge/lint.ts` (new `checkPaths`, `checkWarnings`; called from `lint`)
- Modify: `knowledge/lint.test.ts`

**Interfaces:**
- Consumes: `Concept`, `Finding`, `lint` from Task 1.
- Produces: `export function repoPaths(c: Concept): string[]` (the `resource` plus every `sources[].resource` that is not a URL); `export function resolveLink(fromFile: string, target: string): string | null` (bundle-relative posix path, fragment stripped, `null` for an absolute target).

- [ ] **Step 1: Write the failing tests** (append to `lint.test.ts`):

```ts
describe("paths and links", () => {
  test("a resource or source path that does not exist is E5", async () => {
    edit("components/engine.md", (s) => s.replace("resource: src/engine.rs", "resource: src/missing.rs\nsources:\n  - { resource: docs/nope.md, title: Nope }\n  - { resource: https://example.com/spec, title: Web }"));
    const r = await run();
    expect(codes(r)).toEqual(["E5", "E5"]);
    expect(r.errors.map((e) => e.message).join(" ")).toContain("src/missing.rs");
  });

  test("a broken relative link is E6", async () => {
    edit("terms/run.md", (s) => s.replace("(../components/engine.md)", "(../components/motor.md)"));
    const r = await run();
    expect(codes(r)).toEqual(["E6"]);
    expect(r.errors[0].message).toContain("components/motor.md");
  });

  test("links_with_fragments_and_dot_prefixes_resolve", async () => {
    edit("terms/run.md", (s) => s.replace("(../components/engine.md)", "(./../components/engine.md#interface)"));
    expect((await run()).errors).toEqual([]);
    edit("terms/run.md", (s) => s.replace("(./../components/engine.md#interface)", "(/knowledge/components/engine.md)"));
    expect(codes(await run())).toEqual(["E6"]);
  });

  test("a tag used once is W1, an orphan is W2, an empty Related on a Component is W5", async () => {
    const r = await run();
    const w = r.warnings.map((x) => `${x.code} ${x.file}`).sort();
    // `fixture` is used once (engine), `engine` twice; nothing links to run-it except engine, so no orphan
    expect(w).toEqual(["W1 components/engine.md"]);
    edit("components/engine.md", (s) => s.replace(/## Related\n[\s\S]*$/, "## Related\n"));
    const r2 = await run();
    const w2 = r2.warnings.map((x) => x.code).sort();
    expect(w2).toContain("W5");
    expect(w2.filter((c) => c === "W2").length).toBe(5); // the five concepts only engine linked to
  });

  test("a draft older than 90 days is W3 and a long body is W4", async () => {
    edit("terms/run.md", (s) => s.replace("status: draft", "status: draft\nverified:\n  - { by: human:jonas, at: 2026-01-01 }"));
    edit("runbooks/run-it.md", (s) => s + "\n" + "line\n".repeat(400));
    const w = (await run()).warnings.map((x) => x.code);
    expect(w).toContain("W3");
    expect(w).toContain("W4");
  });
});
```
The W2 count assumes the fixture's only inbound links are from `engine.md` (each other concept links back to engine only). Keep the fixture that way.

- [ ] **Step 2: Run**: `bun test knowledge/` — Expected: the new tests FAIL (no E5 for missing paths, no E6, no warnings).

- [ ] **Step 3: Implement.** Add to `lint.ts`:

```ts
export function repoPaths(c: Concept): string[] {
  const out: string[] = [];
  if (typeof c.fm.resource === "string") out.push(c.fm.resource.split("#")[0]);
  const sources = c.fm.sources;
  if (Array.isArray(sources)) {
    for (const s of sources) {
      const r = s && typeof s === "object" ? (s as any).resource : undefined;
      if (typeof r === "string" && !/^[a-z]+:\/\//i.test(r)) out.push(r.split("#")[0]);
    }
  }
  return out;
}

export function resolveLink(fromFile: string, target: string): string | null {
  const noFrag = target.split("#")[0];
  if (noFrag === "") return fromFile; // a pure fragment points at itself
  if (noFrag.startsWith("/")) return null;
  const p = posix.normalize(posix.join(posix.dirname(fromFile), noFrag));
  return p.startsWith("..") ? null : p;
}

function checkPaths(c: Concept, repoRoot: string, bundleDir: string, errors: Finding[]) {
  for (const p of repoPaths(c)) {
    if (!existsSync(join(repoRoot, p))) errors.push({ code: "E5", file: c.file, message: `path \`${p}\` does not exist in the repository` });
  }
  for (const t of c.links) {
    const r = resolveLink(c.file, t);
    if (r === null || !existsSync(join(bundleDir, r)) || (r.endsWith("/") === false && statSync(join(bundleDir, r)).isDirectory())) {
      errors.push({ code: "E6", file: c.file, message: `link \`${t}\` does not resolve${r ? ` (${r})` : ""}` });
    }
  }
}

const DAY_MS = 86_400_000;

function checkWarnings(concepts: Concept[], now: Date, warnings: Finding[]) {
  const tagCount = new Map<string, number>();
  const inbound = new Map<string, number>();
  for (const c of concepts) {
    for (const t of Array.isArray(c.fm.tags) ? c.fm.tags : []) tagCount.set(String(t), (tagCount.get(String(t)) ?? 0) + 1);
    for (const l of c.links) {
      const r = resolveLink(c.file, l);
      if (r && r !== c.file) inbound.set(r, (inbound.get(r) ?? 0) + 1);
    }
  }
  for (const c of concepts) {
    const w = (code: string, message: string) => warnings.push({ code, file: c.file, message });
    for (const t of Array.isArray(c.fm.tags) ? c.fm.tags : []) if (tagCount.get(String(t)) === 1) w("W1", `tag \`${t}\` is used by this concept only`);
    if (!inbound.has(c.file)) w("W2", "no other concept links here");
    if (c.fm.status === "draft") {
      const dates = (Array.isArray(c.fm.verified) ? c.fm.verified : []).map((v: any) => Date.parse(v?.at)).filter((n: number) => !Number.isNaN(n));
      const newest = dates.length ? Math.max(...dates) : NaN;
      if (!Number.isNaN(newest) && now.getTime() - newest > 90 * DAY_MS) w("W3", "draft for more than 90 days");
    }
    if (c.body.split("\n").length > 400) w("W4", "body is over 400 lines");
    if (c.fm.type === "Component") {
      const i = c.headings.indexOf("## Related");
      const after = i >= 0 ? c.body.slice(c.body.indexOf("## Related") + "## Related".length) : "";
      if (!/\]\(/.test(after)) w("W5", "a Component should link its schemas, interfaces, decisions and terms under ## Related");
    }
  }
}
```
In `lint`, after the concept loop: `for (const c of concepts) checkPaths(c, repoRoot, bundleDir, errors); checkWarnings(concepts, opts.now ?? new Date(), warnings);`. The W3 rule falls back to the file's first git commit when there is no `verified`; Task 4 adds that once `gitDate` exists, so for now a draft without `verified` gets no W3.

- [ ] **Step 4: Run**: `bun test knowledge/` — Expected: PASS. If the W2 count differs, list the fixture's links; the expectation is that only `engine.md` links outward to the other five.

- [ ] **Step 5: Commit**

```bash
git add -A knowledge/lint.ts knowledge/lint.test.ts knowledge/__fixtures__
git commit -m "feat(knowledge): the lint checks resource and source paths, relative links, and warns on tags, orphans, old drafts

Co-Authored-By: Claude Fable 5.1 <noreply@anthropic.com>"
```

---

### Task 3: Generated indexes, `--fix`, `--check`, and `log.md`

**Files:**
- Modify: `knowledge/lint.ts` (`generateIndexes`, `checkIndexes`, `checkLog`, CLI flags)
- Modify: `knowledge/lint.test.ts`
- Modify: `knowledge/__fixtures__/conformant/knowledge/*/index.md` (the generated files, committed)

**Interfaces:**
- Produces: `export function generateIndexes(bundleDir: string, concepts: Concept[]): Map<string, string>` (bundle-relative path → full file content, including the root); `export const GENERATED_MARK = "<!-- generated -->"`; `export const DIR_TITLES: Record<string, [string, string]>` (directory → [heading, one-line description]).

- [ ] **Step 1: Write the failing tests**:

```ts
import { generateIndexes, GENERATED_MARK } from "./lint";

describe("indexes and log", () => {
  test("a directory index lists its concepts by title with their descriptions", async () => {
    const r = await run();
    const idx = generateIndexes(bundle, r.concepts);
    expect(idx.get("components/index.md")).toBe("# Components\n\nThe units of the architecture, one responsibility each.\n\n* [Engine](engine.md) - Runs the fixture\n");
    expect([...idx.keys()].sort()).toEqual(["components/index.md", "decisions/index.md", "index.md", "interfaces/index.md", "runbooks/index.md", "schemas/index.md", "terms/index.md"]);
  });

  test("the root index keeps its hand-written header and lists the six directories after the marker", async () => {
    const r = await run();
    const root = generateIndexes(bundle, r.concepts).get("index.md")!;
    expect(root.startsWith("---\nokf_version: \"0.2\"\n---\n# Fixture bundle\n\nA six-concept bundle used by the lint's tests.\n\n" + GENERATED_MARK + "\n")).toBe(true);
    expect(root).toContain("* [Components](components/) - The units of the architecture, one responsibility each.");
    expect(root).toContain("* [Terms](terms/) - ");
  });

  test("an index that differs from the generated one is E8, and --fix writes it", async () => {
    writeFileSync(join(bundle, "components", "index.md"), "# Components\n\n* stale\n");
    const r = await run();
    expect(codes(r)).toEqual(["E8"]);
    expect(r.errors[0].file).toBe("components/index.md");
    for (const [p, content] of r.indexes) writeFileSync(join(bundle, p), content);
    expect((await run()).errors).toEqual([]);
  });

  test("a missing directory index is E8 too", async () => {
    rmSync(join(bundle, "terms", "index.md"));
    expect(codes(await run())).toEqual(["E8"]);
  });

  test("fix_is_idempotent", async () => {
    const r1 = await run();
    for (const [p, content] of r1.indexes) writeFileSync(join(bundle, p), content);
    const r2 = await run();
    expect(r2.errors).toEqual([]);
    for (const [p, content] of r2.indexes) expect(readFileSync(join(bundle, p), "utf8")).toBe(content);
  });

  test("a log line not in the dated form is E8", async () => {
    edit("log.md", (s) => s + "added something without a date\n");
    const r = await run();
    expect(codes(r)).toEqual(["E8"]);
    expect(r.errors[0].file).toBe("log.md");
  });

  test("a root index without the marker is E8", async () => {
    edit("index.md", (s) => s.replace(GENERATED_MARK + "\n", ""));
    expect(codes(await run())).toEqual(["E8"]);
  });
});
```
Before running, generate the fixture's directory indexes once by hand to match the generator's output (Step 3 shows the exact format) and commit them with the fixture: `components/index.md`, `schemas/index.md`, `interfaces/index.md`, `runbooks/index.md`, `decisions/index.md`, `terms/index.md`, and the root `index.md` with the six-directory listing after the marker.

- [ ] **Step 2: Run**: `bun test knowledge/` — Expected: FAIL (`generateIndexes` not exported).

- [ ] **Step 3: Implement**:

```ts
export const GENERATED_MARK = "<!-- generated -->";
export const DIR_TITLES: Record<string, [string, string]> = {
  components: ["Components", "The units of the architecture, one responsibility each."],
  schemas: ["Schemas", "The data shapes the code reads and writes."],
  interfaces: ["Interfaces", "What a person or an agent calls: MCP tools, CLI, HTTP routes, UI views."],
  runbooks: ["Runbooks", "Procedures with commands and the output that says they worked."],
  decisions: ["Decisions", "Rulings that constrain future work, with their reasons and costs."],
  terms: ["Terms", "The glossary the other concepts use."],
};

const entry = (c: Concept, from: string) =>
  `* [${String(c.fm.title)}](${posix.relative(from, c.file)}) - ${String(c.fm.description)}`;

export function generateIndexes(bundleDir: string, concepts: Concept[]): Map<string, string> {
  const out = new Map<string, string>();
  const byTitle = (a: Concept, b: Concept) => String(a.fm.title).localeCompare(String(b.fm.title));
  for (const dir of DIRS) {
    const [heading, desc] = DIR_TITLES[dir];
    const list = concepts.filter((c) => c.dir === dir).sort(byTitle);
    const lines = [`# ${heading}`, "", desc, ""];
    for (const c of list) lines.push(entry(c, dir));
    out.set(`${dir}/index.md`, lines.join("\n") + (list.length ? "\n" : ""));
  }
  const rootPath = join(bundleDir, "index.md");
  const existing = existsSync(rootPath) ? readFileSync(rootPath, "utf8") : "";
  const markAt = existing.indexOf(GENERATED_MARK);
  const header = markAt >= 0 ? existing.slice(0, markAt) : `---\nokf_version: "0.2"\n---\n# Knowledge\n\n`;
  const dirs = DIRS.map((d) => `* [${DIR_TITLES[d][0]}](${d}/) - ${DIR_TITLES[d][1]}`);
  out.set("index.md", `${header}${GENERATED_MARK}\n\n# Directories\n\n${dirs.join("\n")}\n`);
  return out;
}

function checkIndexes(bundleDir: string, indexes: Map<string, string>, errors: Finding[]) {
  for (const [p, want] of indexes) {
    const abs = join(bundleDir, p);
    if (!existsSync(abs)) { errors.push({ code: "E8", file: p, message: "index.md is missing; run `bun knowledge/lint.ts --fix`" }); continue; }
    if (p === "index.md" && !readFileSync(abs, "utf8").includes(GENERATED_MARK)) { errors.push({ code: "E8", file: p, message: `the root index needs a \`${GENERATED_MARK}\` marker after its hand-written header` }); continue; }
    if (readFileSync(abs, "utf8") !== want) errors.push({ code: "E8", file: p, message: "index.md differs from the generated listing; run `bun knowledge/lint.ts --fix`" });
  }
}

function checkLog(bundleDir: string, errors: Finding[]) {
  const p = join(bundleDir, "log.md");
  if (!existsSync(p)) return;
  const lines = readFileSync(p, "utf8").split("\n");
  lines.forEach((l, i) => {
    if (l.trim() === "" || l.startsWith("# ")) return;
    if (!/^- \d{4}-\d{2}-\d{2} \S/.test(l)) errors.push({ code: "E8", file: "log.md", message: `line ${i + 1} is not \`- YYYY-MM-DD <text>\`` });
  });
}
```
In `lint`: replace `const indexes = new Map...` with `const indexes = generateIndexes(bundleDir, concepts); checkIndexes(bundleDir, indexes, errors); checkLog(bundleDir, errors);`. In the CLI block: when `args.fix`, write every entry of `r.indexes` whose content differs, print `wrote <path>` for each, then re-run `lint` and report that result; `--check` is the default behaviour (errors include E8), so it needs no extra code beyond accepting the flag.

- [ ] **Step 4: Run**: `bun test knowledge/` — Expected: PASS. Then regenerate the fixture indexes with the generator itself to be sure they are byte-identical: a one-off `bun -e` that imports `lint`, runs it on the fixture and writes `indexes`; commit the result.

- [ ] **Step 5: Commit**

```bash
git add -A knowledge/lint.ts knowledge/lint.test.ts knowledge/__fixtures__
git commit -m "feat(knowledge): generated index.md per directory and root, --fix and --check, log.md form

Co-Authored-By: Claude Fable 5.1 <noreply@anthropic.com>"
```

---

### Task 4: Staleness from git

**Files:**
- Modify: `knowledge/lint.ts` (`gitLastCommit`, `checkStale`; W3 fallback)
- Modify: `knowledge/lint.test.ts`

**Interfaces:**
- Produces: `export async function gitLastCommit(repoRoot: string, repoPath: string): Promise<string | null>` (ISO instant of `git log -1 --format=%cI -- <path>`, null when git fails or the path has no commits); the default for `LintOptions.gitDate`.

- [ ] **Step 1: Write the failing tests**:

```ts
import { execSync } from "node:child_process";
import { gitLastCommit } from "./lint";

function gitRepo(dir: string) {
  const g = (cmd: string) => execSync(`git -c user.name=t -c user.email=t@t ${cmd}`, { cwd: dir, stdio: "pipe" });
  g("init -q");
  g("add -A");
  g("commit -q -m one --date=2026-10-01T10:00:00Z");
  return g;
}

describe("staleness", () => {
  test("a stable concept whose resource changed after its verification is E9", async () => {
    const g = gitRepo(root);
    writeFileSync(join(root, "src", "engine.rs"), "pub fn run() { /* changed */ }\n");
    g("add -A"); g("commit -q -m two --date=2026-11-01T10:00:00Z");
    const r = await lint(bundle, root, { gitDate: (p) => gitLastCommit(root, p) });
    expect(codes(r)).toEqual(["E9"]);
    expect(r.errors[0].file).toBe("components/engine.md");
    expect(r.errors[0].message).toContain("src/engine.rs");
  });

  test("a_same_day_later_commit_is_stale", async () => {
    const g = gitRepo(root);
    writeFileSync(join(root, "src", "engine.rs"), "pub fn run() { 1 }\n");
    g("add -A"); g("commit -q -m two --date=2026-10-30T23:00:00Z"); // verified at 2026-10-30 means 00:00Z
    expect(codes(await lint(bundle, root, { gitDate: (p) => gitLastCommit(root, p) }))).toEqual(["E9"]);
  });

  test("a draft, a deprecated or a re-verified concept is not stale", async () => {
    const g = gitRepo(root);
    writeFileSync(join(root, "src", "engine.rs"), "pub fn run() { 2 }\n");
    g("add -A"); g("commit -q -m two --date=2026-11-01T10:00:00Z");
    edit("components/engine.md", (s) => s.replace("status: stable", "status: draft"));
    expect((await lint(bundle, root, { gitDate: (p) => gitLastCommit(root, p) })).errors).toEqual([]);
    edit("components/engine.md", (s) => s.replace("status: draft", "status: stable").replace("at: 2026-10-30 }", "at: 2026-10-30 }\n  - { by: human:jonas, at: 2026-11-02 }"));
    expect((await lint(bundle, root, { gitDate: (p) => gitLastCommit(root, p) })).errors).toEqual([]);
  });

  test("a source path counts too, and a path with no commits is not stale", async () => {
    const g = gitRepo(root);
    mkdirSync(join(root, "docs"), { recursive: true });
    writeFileSync(join(root, "docs", "spec.md"), "# spec\n");
    g("add -A"); g("commit -q -m spec --date=2026-11-01T10:00:00Z");
    edit("components/engine.md", (s) => s.replace("resource: src/engine.rs", "resource: src/engine.rs\nsources:\n  - { resource: docs/spec.md, title: Spec }"));
    expect(codes(await lint(bundle, root, { gitDate: (p) => gitLastCommit(root, p) }))).toEqual(["E9"]);
    writeFileSync(join(root, "docs", "uncommitted.md"), "x");
    edit("components/engine.md", (s) => s.replace("docs/spec.md", "docs/uncommitted.md"));
    expect((await lint(bundle, root, { gitDate: (p) => gitLastCommit(root, p) })).errors).toEqual([]);
  });

  test("a draft without verified falls back to its first commit for W3", async () => {
    const g = gitRepo(root);
    g("commit -q --allow-empty -m later --date=2026-11-01T10:00:00Z");
    const r = await lint(bundle, root, { gitDate: (p) => gitLastCommit(root, p), now: new Date("2027-02-01T00:00:00Z") });
    expect(r.warnings.filter((w) => w.code === "W3").length).toBe(5); // the five draft concepts
  });
});
```
The W3 fallback uses the concept's *first* commit (`git log --diff-filter=A -1 --format=%cI -- knowledge/<file>`), so the lint needs a second helper, `gitFirstCommit`; add it to the import and to Step 3.

- [ ] **Step 2: Run**: `bun test knowledge/` — Expected: FAIL (`gitLastCommit` not exported; no E9).

- [ ] **Step 3: Implement**:

```ts
function gitDate(repoRoot: string, args: string[]): string | null {
  const r = Bun.spawnSync(["git", "log", "-1", "--format=%cI", ...args], { cwd: repoRoot, stdout: "pipe", stderr: "pipe" });
  if (r.exitCode !== 0) return null;
  const s = r.stdout.toString().trim();
  return s === "" ? null : s;
}
export async function gitLastCommit(repoRoot: string, repoPath: string): Promise<string | null> {
  return gitDate(repoRoot, ["--", repoPath]);
}
export async function gitFirstCommit(repoRoot: string, repoPath: string): Promise<string | null> {
  return gitDate(repoRoot, ["--diff-filter=A", "--", repoPath]);
}

function newestVerified(c: Concept): number {
  if (c.fm.generated && typeof (c.fm.generated as any).at === "string") return Date.parse((c.fm.generated as any).at);
  const list = Array.isArray(c.fm.verified) ? c.fm.verified : c.fm.verified ? [c.fm.verified] : [];
  const ts = list.map((v: any) => Date.parse(String(v?.at))).filter((n: number) => !Number.isNaN(n));
  return ts.length ? Math.max(...ts) : NaN;
}

async function checkStale(c: Concept, bundleRel: string, opts: Required<Pick<LintOptions, "gitDate">>, errors: Finding[]) {
  if (c.fm.status !== "stable") return;
  const verifiedAt = newestVerified(c);
  if (Number.isNaN(verifiedAt)) return; // E4 already reported
  for (const p of repoPaths(c)) {
    const iso = await opts.gitDate(p);
    if (!iso) continue;
    if (Date.parse(iso) > verifiedAt) {
      errors.push({ code: "E9", file: c.file, message: `stale: \`${p}\` changed at ${iso}, after the last verification; re-verify or set status: draft` });
    }
  }
}
```
Wire into `lint`: compute `const bundleRel = posix.relative(repoRoot, bundleDir)` (for the W3 fallback path `${bundleRel}/${c.file}`), `const gitDateFn = opts.gitDate ?? ((p) => gitLastCommit(repoRoot, p))`, and `for (const c of concepts) await checkStale(c, bundleRel, { gitDate: gitDateFn }, errors);`. In `checkWarnings`, make it async and, for a draft with no `verified`, call `gitFirstCommit(repoRoot, `${bundleRel}/${c.file}`)` through a second injectable `opts.gitFirst` defaulting to `gitFirstCommit`; the test above passes `gitDate` only, so default `gitFirst` to a function that uses `opts.gitDate` when it is a test double: implement as `const gitFirstFn = opts.gitFirst ?? (opts.gitDate ? opts.gitDate : (p) => gitFirstCommit(repoRoot, p))`. Add `gitFirst?: (repoPath: string) => Promise<string | null>` to `LintOptions`. Note: when `gitDate` is the `noGit` double, drafts without `verified` get no W3, which keeps the Task 1–3 expectations intact.

- [ ] **Step 4: Run**: `bun test knowledge/` — Expected: PASS. The `--date` flag sets the author date; `%cI` is the committer date, so also set `GIT_COMMITTER_DATE` in the test helper: change `g` to prefix the command with `GIT_COMMITTER_DATE=<same date>` via `execSync(cmd, { env: { ...process.env, GIT_COMMITTER_DATE: date } })`, passing the date as a second argument to `g`. Adjust the helper accordingly before judging a failure.

- [ ] **Step 5: Commit**

```bash
git add -A knowledge/lint.ts knowledge/lint.test.ts
git commit -m "feat(knowledge): a stable concept is stale when its sources have a newer commit than its verification

Co-Authored-By: Claude Fable 5.1 <noreply@anthropic.com>"
```

---

### Task 5: The generated CLI reference

**Files:**
- Create: `knowledge/gen-cli.ts`, `knowledge/gen-cli.test.ts`, `knowledge/__fixtures__/fake-singularrag` (an executable shell script)
- Modify: `knowledge/lint.ts` (`--with-binary` check)

**Interfaces:**
- Produces: `export async function generateCli(binary: string, at: Date): Promise<string>` (the full `interfaces/cli.md` text); `export function parseCommands(help: string): { name: string; summary: string }[]`.

- [ ] **Step 1: Write the fake binary** `knowledge/__fixtures__/fake-singularrag` (`chmod +x`):

```sh
#!/bin/sh
case "$1" in
  --help|"") cat <<'EOF'
Repo map with retrieval provenance for coding agents

Usage: singularrag [OPTIONS] <COMMAND>

Commands:
  index     Build or refresh .singularrag/index.db
  doctor    Check Ollama, the configured models and the knowledge queue
  help      Print this message or the help of the given subcommand(s)

Options:
      --repo <PATH>  Repo root. Defaults to the current directory
  -h, --help         Print help
  -V, --version      Print version
EOF
  ;;
  index) printf 'Build or refresh .singularrag/index.db\n\nUsage: singularrag index [OPTIONS]\n\nOptions:\n      --repo <PATH>  Repo root. Defaults to the current directory\n  -h, --help         Print help\n' ;;
  doctor) printf 'Check Ollama, the configured models and the knowledge queue\n\nUsage: singularrag doctor [OPTIONS]\n\nOptions:\n      --repo <PATH>  Repo root. Defaults to the current directory\n  -h, --help         Print help\n' ;;
  *) echo "unknown" >&2; exit 2 ;;
esac
```

- [ ] **Step 2: Write the failing tests** `knowledge/gen-cli.test.ts`:

```ts
import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { generateCli, parseCommands } from "./gen-cli";
import { lint } from "./lint";
import { cpSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";

const FAKE = join(import.meta.dir, "__fixtures__", "fake-singularrag");
const AT = new Date("2026-10-30T12:00:00Z");

describe("gen-cli", () => {
  test("parses the Commands block and skips help", () => {
    const help = "Usage: x\n\nCommands:\n  index     Build\n  doctor    Check\n  help      Print this\n\nOptions:\n";
    expect(parseCommands(help)).toEqual([{ name: "index", summary: "Build" }, { name: "doctor", summary: "Check" }]);
  });

  test("generates a conformant Interface with one section per command", async () => {
    const md = await generateCli(FAKE, AT);
    expect(md.startsWith("---\ntype: Interface\ntitle: CLI\n")).toBe(true);
    expect(md).toContain("generated: { by: process:okf-gen-cli, at: 2026-10-30T12:00:00Z }");
    expect(md).toContain("status: stable");
    expect(md).toContain("### `singularrag index`");
    expect(md).toContain("### `singularrag doctor`");
    expect(md).not.toContain("### `singularrag help`");
    for (const h of ["## Contract", "## Example", "## Related"]) expect(md).toContain(h);
  });

  test("a_missing_binary_is_an_error_not_a_skip", async () => {
    await expect(generateCli("/nonexistent/singularrag", AT)).rejects.toThrow("/nonexistent/singularrag");
    const root = mkdtempSync(join(tmpdir(), "okf-"));
    cpSync(join(import.meta.dir, "__fixtures__", "conformant"), root, { recursive: true });
    const r = await lint(join(root, "knowledge"), root, { gitDate: async () => null, binary: "/nonexistent/singularrag" });
    expect(r.errors.map((e) => e.code)).toContain("E10");
  });

  test("--with-binary flags a hand-edited or missing cli.md as E10 and accepts a fresh one", async () => {
    const root = mkdtempSync(join(tmpdir(), "okf-"));
    cpSync(join(import.meta.dir, "__fixtures__", "conformant"), root, { recursive: true });
    const bundle = join(root, "knowledge");
    let r = await lint(bundle, root, { gitDate: async () => null, binary: FAKE });
    expect(r.errors.map((e) => e.code)).toContain("E10"); // interfaces/cli.md missing
    writeFileSync(join(bundle, "interfaces", "cli.md"), await generateCli(FAKE, AT));
    r = await lint(bundle, root, { gitDate: async () => null, binary: FAKE });
    expect(r.errors.filter((e) => e.code === "E10")).toEqual([]);
    writeFileSync(join(bundle, "interfaces", "cli.md"), (await generateCli(FAKE, AT)).replace("Build or refresh", "Hand edited"));
    r = await lint(bundle, root, { gitDate: async () => null, binary: FAKE });
    expect(r.errors.map((e) => e.code)).toContain("E10");
  });
});
```
(The comparison ignores the `generated.at` line, so a fresh generation with a different timestamp still matches.)

- [ ] **Step 3: Run**: `bun test knowledge/` — Expected: FAIL (module `./gen-cli` missing).

- [ ] **Step 4: Implement `knowledge/gen-cli.ts`**:

```ts
#!/usr/bin/env bun
// Regenerates knowledge/interfaces/cli.md from the binary's --help (design §4, generated content).
// Run: bun knowledge/gen-cli.ts <path-to-singularrag>

import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export function parseCommands(help: string): { name: string; summary: string }[] {
  const lines = help.split("\n");
  const start = lines.findIndex((l) => l.trim() === "Commands:");
  if (start < 0) return [];
  const out: { name: string; summary: string }[] = [];
  for (const l of lines.slice(start + 1)) {
    if (l.trim() === "") break;
    const m = /^\s+(\S+)\s+(.*)$/.exec(l);
    if (m && m[1] !== "help") out.push({ name: m[1], summary: m[2].trim() });
  }
  return out;
}

function help(binary: string, args: string[]): string {
  const r = Bun.spawnSync([binary, ...args], { stdout: "pipe", stderr: "pipe" });
  if (r.exitCode !== 0) throw new Error(`${binary} ${args.join(" ")} exited ${r.exitCode}: ${r.stderr.toString()}`);
  return r.stdout.toString();
}

export async function generateCli(binary: string, at: Date): Promise<string> {
  if (!existsSync(binary)) throw new Error(`binary not found: ${binary}`);
  const top = help(binary, ["--help"]);
  const commands = parseCommands(top);
  const sections = commands.map((c) => `### \`singularrag ${c.name}\`\n\n${c.summary}\n\n\`\`\`\n${help(binary, [c.name, "--help"]).trimEnd()}\n\`\`\`\n`);
  return [
    "---",
    "type: Interface",
    "title: CLI",
    "description: Every singularrag subcommand with its flags, as the binary prints them",
    "status: stable",
    `generated: { by: process:okf-gen-cli, at: ${at.toISOString().replace(/\.\d{3}Z$/, "Z")} }`,
    "resource: crates/singularrag/src/main.rs",
    "tags: [cli]",
    "---",
    "",
    "The command-line surface of singularrag. This file is generated from `singularrag --help` and each subcommand's `--help` by `bun knowledge/gen-cli.ts`; do not edit it by hand. Every command takes `--repo <dir>` (default: the current directory).",
    "",
    "## Contract",
    "",
    "```",
    top.trimEnd(),
    "```",
    "",
    ...sections,
    "## Example",
    "",
    "```sh",
    "singularrag --repo . index",
    "singularrag --repo . doctor",
    "```",
    "",
    "## Related",
    "",
    "- [MCP tools](mcp-tools.md)",
    "- [HTTP API](http-api.md)",
    "- [Indexer](../components/indexer.md)",
    "",
  ].join("\n");
}

if (import.meta.main) {
  const binary = process.argv[2];
  if (!binary) { console.error("usage: bun knowledge/gen-cli.ts <path-to-singularrag>"); process.exit(2); }
  const out = join(import.meta.dir, "interfaces", "cli.md");
  writeFileSync(out, await generateCli(binary, new Date()));
  console.log(`wrote ${out}`);
}
```
In `lint.ts`, add the `--with-binary` check after the other checks:

```ts
const stripAt = (s: string) => s.replace(/^generated: .*$/m, "generated: <at>");
async function checkCli(bundleDir: string, binary: string | undefined, errors: Finding[]) {
  if (!binary) return;
  const file = "interfaces/cli.md";
  let fresh: string;
  try {
    const { generateCli } = await import("./gen-cli");
    fresh = await generateCli(binary, new Date());
  } catch (e) {
    errors.push({ code: "E10", file, message: `cannot regenerate the CLI reference: ${(e as Error).message}` });
    return;
  }
  const abs = join(bundleDir, file);
  if (!existsSync(abs)) { errors.push({ code: "E10", file, message: "missing; run `bun knowledge/gen-cli.ts <binary>`" }); return; }
  if (stripAt(readFileSync(abs, "utf8")) !== stripAt(fresh)) errors.push({ code: "E10", file, message: "differs from the binary's --help; run `bun knowledge/gen-cli.ts <binary>`" });
}
```
Call `await checkCli(bundleDir, opts.binary, errors)` in `lint`. The `## Related` links in the generated file point at concepts Tasks 8–10 create; until then the fixture-based tests never lint a real `cli.md` with links (the fake-binary test only checks E10), and the real bundle's `cli.md` is generated in Task 10 after those concepts exist.

- [ ] **Step 5: Run**: `bun test knowledge/` — Expected: PASS.

- [ ] **Step 6: Commit**

```bash
chmod +x knowledge/__fixtures__/fake-singularrag
git add -A knowledge/gen-cli.ts knowledge/gen-cli.test.ts knowledge/__fixtures__/fake-singularrag knowledge/lint.ts
git commit -m "feat(knowledge): generate interfaces/cli.md from --help; --with-binary fails on hand edits

Co-Authored-By: Claude Fable 5.1 <noreply@anthropic.com>"
```

---

### Task 6: The bundle scaffold, discovery files and CI

**Files:**
- Create: `knowledge/index.md`, `knowledge/log.md`, the six directories each with a generated `index.md`
- Create: `AGENTS.md`
- Modify: `README.md` (shrink), `.github/workflows/ci.yml`

**Interfaces:**
- Consumes: `bun knowledge/lint.ts --fix` (Task 3).

- [ ] **Step 1: Write the root index header** `knowledge/index.md`:

```markdown
---
okf_version: "0.2"
---
# singularrag knowledge

singularrag is a local, model-optional tool for a person understanding a corpus. It indexes code, text documents and database schemas (Prisma, SQL DDL) from one or several folders into a single SQLite map, extracts people, systems, concepts, processes and their steps with a local Ollama model, and shows the result as a ranked map, a knowledge graph, Journeys and a retrieval panel where every item carries its provenance. The same index is served to coding agents over MCP; that side is frozen. The person is the user.

This bundle is the truth about how it is built and why. It is an [Open Knowledge Format](https://github.com/googlecloudplatform/open-knowledge-format) bundle: every file below is a concept with `type`, `title`, `description` and `status` in its frontmatter; `stable` concepts carry the date a person last checked them against the code, and the lint (`bun knowledge/lint.ts`) fails when the code has moved since.

Start here, in order: [Indexer](components/indexer.md), [Store](components/store.md), [Index tables](schemas/index-tables.md), [Ranking](components/ranking.md), [Map](components/map.md), then the [Decisions](decisions/) before changing anything they constrain. The [Terms](terms/) define the words the rest use.

<!-- generated -->
```
(The three "start here" links resolve only after Tasks 8–9; until then the lint reports E6 on the root index? No: the root index is a reserved file and is not a concept, so its links are not checked. Leave them.)

`knowledge/log.md`:
```markdown
# Log

- 2026-10-30 created the bundle: lint, generated indexes, the six directories
```

- [ ] **Step 2: Create the six directories** with a `.gitkeep`-free approach: run `bun knowledge/lint.ts --fix` after creating the directories with `mkdir -p knowledge/{components,schemas,interfaces,runbooks,decisions,terms}`; the generator writes an `index.md` into each (empty listing). Then `bun knowledge/lint.ts --check` — Expected: `0 concepts, 0 errors, 0 warnings`, exit 0.

- [ ] **Step 3: `AGENTS.md`** at the repository root:

```markdown
# For agents working in this repository

The truth about singularrag's architecture, data model, interfaces, procedures and decisions is the knowledge bundle under `knowledge/`; start at `knowledge/index.md` and read the Decisions before changing what they constrain. When you change code under a `stable` concept's `resource` or `sources`, re-read the concept and either add a `verified` entry (only a human does this) or set its `status: draft`; `bun knowledge/lint.ts` tells you which concepts your change made stale and fails until you do. Dated specs and plans under `docs/` are history, not instructions.
```

- [ ] **Step 4: Shrink the README.** Replace everything from `## Does it earn its place?` (line 81) to the end with:

```markdown
## Where the knowledge is

Everything about how singularrag is built, what it stores, what it serves and why it is the way it is lives in the knowledge bundle at [`knowledge/index.md`](knowledge/index.md): components, schemas, interfaces, runbooks, decisions and terms, each checked against the code it describes. The measured results of every eval and walk run stay in [`eval/README.md`](eval/README.md). Dated design specs and plans under `docs/` are history.
```
Keep `## Install`, `## Connect an agent` and `## See what the agent was given` as they are; update the first paragraph to the product statement used in the bundle's root index (the current one still says "for coding agents"), and change `Status:` to `Status: v0; the person-facing UI, the agent tools and the walks gate are in place.` The sections removed (the agent's view, CLI, workspaces and documents, local models, the vault question set, Design) become concepts in Tasks 7–11; the vault paragraph is dropped, not moved.

- [ ] **Step 5: CI.** In `.github/workflows/ci.yml`, change the checkout to `- uses: actions/checkout@v4\n        with:\n          fetch-depth: 0`, and add after the UI step:

```yaml
      - name: Lint the knowledge bundle
        run: |
          bun test knowledge/
          bun knowledge/lint.ts --check
```
and after `cargo test --workspace --locked`:
```yaml
      - run: cargo build -p singularrag
      - run: bun knowledge/lint.ts --check --with-binary target/debug/singularrag
```
Until Task 10 generates `interfaces/cli.md`, the last step would fail on E10 (missing file); so in this task add the step but guard it with `if: hashFiles('knowledge/interfaces/cli.md') != ''`, and remove the guard in Task 10.

- [ ] **Step 6: Verify locally**: `bun test knowledge/ && bun knowledge/lint.ts --check` — Expected: tests pass, `0 concepts, 0 errors, 0 warnings`.

- [ ] **Step 7: Commit**

```bash
git add -A knowledge/index.md knowledge/log.md knowledge/components knowledge/schemas knowledge/interfaces knowledge/runbooks knowledge/decisions knowledge/terms AGENTS.md README.md .github/workflows/ci.yml
git commit -m "docs(knowledge): bundle scaffold with the root index, AGENTS.md, a shorter README, and the CI job

Co-Authored-By: Claude Fable 5.1 <noreply@anthropic.com>"
```

---

### Task 7: The ten Terms

**Files:**
- Create: `knowledge/terms/{symbol,section,ref,seed,budget,reason,retrieval,freshness,hop,step}.md`
- Modify: `knowledge/terms/index.md` (regenerated), `knowledge/log.md`

**Interfaces:**
- Consumes: the lint. Produces: the slugs above, linked by every later concept.

- [ ] **Step 1: Write the ten files.** Each: frontmatter `type: Term`, `title`, one-sentence `description`, `status: draft`, `tags` optional; a definition paragraph of three to six sentences; `## Related` with at least one link to a concept that will exist (`../components/indexer.md`, `../components/ranking.md`, `../components/map.md`, `../components/knowledge-layer.md`, `../components/journeys.md`, `../schemas/index-tables.md`, `../interfaces/mcp-tools.md`). The facts each must state, from the code:

- `symbol`: a row in `symbols` with a file, `name`, `kind`, `line_start`, `line_end`, `signature`; produced by tree-sitter tags for code, by the document extractor for sections, keys, elements and documents, and by the schema parsers for `table` and `column`; the unit the map serves and the walks name as `path::name`; ids are not stable across a re-index, so joins use path, name and line.
- `section`: a `symbol` of kind `section` (or `document`, `element`) for a document heading, with its body text in `sections_fts`; the unit the knowledge layer extracts from; identified in gold and in the extraction fixture as `path::heading`.
- `ref`: a row in `refs` (`file_id`, `name`, `line`): a name mentioned by a file, from tags, document mentions (code spans, wiki links, relative link stems), table mentions (property after a dot, string contents) and foreign keys; refs join to symbols by name, which is how referrers, PageRank, blast radius and the `referenced_by` header are computed.
- `seed`: a symbol the ranking starts from: FTS hits on the query, semantic hits from the query embedding, entity hits from the knowledge graph, and `implements` links; seeds carry a boost and a reason; `--no-models` withholds the semantic seed.
- `budget`: the token budget of a `repo_map` call (`approx_tokens` = characters over four, rounded up), clamped, default `DEFAULT_BUDGET`; the map fits ranked symbols into it and reports how many were cut; tier one and locate walks run at 1024, 2048 and 4096.
- `reason`: the recorded explanation of why a symbol ranked (FTS, PageRank, seed kind, pin, note, referenced_by); stored per retrieval item and drawn as sentences in the UI; the agent never sees reasons in the map text.
- `retrieval`: one recorded `repo_map` (or other tool) call: the session label, host, query, budget, and every item with served/cut and its reasons; the UI's rail lists them; items join to current symbols by id, then position, then name.
- `freshness`: the map header's state: `fresh`, or `STALE: N files changed since index`, plus `entities: N pending`, `models: unavailable`; computed from `stale_count` and the knowledge queue; `index_version` is a hash over file paths and content hashes.
- `hop`: one step along relations or mentions from an entity, or along refs for a symbol (blast radius depth); connection walks name `hops` (default 2); `MAX_DEPTH` is 3 for blast radius.
- `step`: one ordered step of a process, with text, a role, the systems it touches, the section that documents it, and derived implemented-by code links (`LINK_LIMIT` 3); extracted by the steps prompt for a section with a `process` entity.

Verify each fact against the code before writing it (grep the constant or table named); a fact you cannot find is not written.

- [ ] **Step 2: Lint and regenerate**: `bun knowledge/lint.ts --fix && bun knowledge/lint.ts --check` — Expected: `10 concepts`, 0 errors; W2 warnings for every term (nothing links to them yet) are expected and disappear by Task 11; E6 must not appear, so every `## Related` link must point at a file that exists: until Tasks 8–11 land, link Terms to each other (`symbol` ↔ `ref`, `section` → `symbol`, `seed` → `budget`, …) and add the component links in Task 11's final pass. Add a `log.md` line: `- 2026-10-30 added the ten terms`.

- [ ] **Step 3: Commit**

```bash
git add -A knowledge/terms knowledge/log.md
git commit -m "docs(knowledge): ten terms: symbol, section, ref, seed, budget, reason, retrieval, freshness, hop, step

Co-Authored-By: Claude Fable 5.1 <noreply@anthropic.com>"
```

---

### Task 8: Components, wave A: indexer, store, extraction, and the index-tables schema

**Files:**
- Create: `knowledge/components/indexer.md`, `knowledge/components/store.md`, `knowledge/components/extraction.md`, `knowledge/schemas/index-tables.md`
- Modify: indexes (regenerated), `knowledge/log.md`

**Interfaces:**
- Produces: the four slugs above, linked by Tasks 9–11.

- [ ] **Step 1: Write the four concepts**, `status: draft`, with `resource` and `sources` as listed and the type's headings. Read the resource file before writing; every fact below is checked against it, and a fact that is no longer true is written as it is, not as listed here.

`components/indexer.md` (`resource: crates/singularrag-core/src/index.rs`; sources `crates/singularrag-core/src/walk.rs`, `docs/superpowers/specs/2026-10-15-singularrag-schema-design.md#3-links`). Responsibility: turn the workspace's files into rows in files, symbols, refs, FTS and the knowledge queue. Interface: `Indexer::new(store, workspace, config)`, `refresh(deadline)`, `refresh_with(deadline, on_file)`, `stale_count()`, `IndexStats` fields. Depends on: the walk (gitignore, deny patterns), `Language::from_path`, the three extractors, the store. Invariants, one bullet each: a file is skipped with a stored reason (`denylisted`, `lockfile`, `too-large` over `MAX_FILE_BYTES` 1 MiB, `unsupported-language`, `binary`, `not-utf8`, `secret-like content`, `parse-error`, `unreadable`) and never aborts the refresh; schema files are processed before every other file; the vocabulary is loaded after the schema phase; every indexed file is stamped with the vocabulary hash it used (`files.vocab`) and a code file whose stamp differs from the current hash is re-indexed once; a deadline leaves unprocessed files counted in `remaining`, never half-written; vanished files are removed before the vocabulary is loaded; `index_version` is a hash over paths and content hashes; a document's sections are queued for extraction, tables and columns never are; one Io or Tags error skips that file only, store errors propagate. Related: `../schemas/index-tables.md`, `../components/extraction.md`, `../components/store.md`, `../decisions/per-file-vocabulary-stamp.md`, `../terms/symbol.md`, `../terms/ref.md`, `../terms/freshness.md`.

`components/store.md` (`resource: crates/singularrag-core/src/store/mod.rs`; sources `crates/singularrag-core/src/store/schema.rs`). Responsibility: open `.singularrag/index.db`, create or rebuild the schema, hold the connection and meta. Interface: `Store::open(path)`, `conn()`, `get_meta`/`set_meta`. Invariants: `SCHEMA_VERSION` (state the current number from the file) and a mismatch drops every table except `extraction_cache`, `embedding_cache`, `steps_cache`, which have their own `CACHE_VERSION` key; a brand-new store creates everything; the index is derived data, but the caches are not, so a version bump costs a re-index and no model call; sqlite-vec is pinned `=0.1.6`; the advisory `indexer_lock` row holds pid and heartbeat. Related: `../schemas/index-tables.md`, `../components/indexer.md`, `../components/knowledge-layer.md`, `../runbooks/re-extract-a-corpus.md`.

`components/extraction.md` (`resource: crates/singularrag-core/src/lang.rs`; sources `crates/singularrag-core/src/doc.rs`, `crates/singularrag-core/src/schema.rs`). Responsibility: turn one file's text into `Tag`s (definitions become symbols, references become refs). Interface: `Language::from_path`, `is_document`, `is_schema`, `extract_tags`, `doc::extract`, `schema::extract`, `schema::table_mentions`. The three categories and their rules: code via each grammar's `tags.scm` (TypeScript, TSX, JavaScript, Rust) with signatures cut at the body and capped at `SIGNATURE_MAX` 160; documents (Markdown, HTML, CSS, JSON, YAML, TOML, text) as sections to heading depth 3, keys to depth 2, mentions from code spans, wiki links and relative link stems, skipped over `DOC_MAX_BYTES` 256 KiB or when minified; schemas (Prisma, SQL DDL) as `table` and `column` symbols named by database names, foreign keys as refs at the column's line, `COPY` and `INSERT` dropped, a malformed statement costing itself; table mentions in code only from a property under a member or field expression or from string contents. Related: `../components/indexer.md`, `../decisions/tables-as-symbols.md`, `../terms/symbol.md`, `../terms/section.md`, `../terms/ref.md`.

`schemas/index-tables.md` (`resource: crates/singularrag-core/src/store/schema.rs`). Shape: one line per table from the DDL with its key columns and purpose (`meta`, `files` incl. `vocab` and `skipped_reason`, `symbols`, `refs`, `symbols_fts`, `sections_fts`, `retrievals`, `retrieval_items`, `indexer_lock`, `entities`, `entity_mentions`, `relations`, `extract_queue` with `stage` and `claimed_at_ms`, `section_embeddings`, `extraction_cache`, `embedding_cache`, `steps`, `step_systems`, `steps_cache`, `table_names`). Written by / Read by: the indexer, the knowledge tick, the engine's retrieval recording, the serve queries. Invariants: symbol ids are not stable across re-index; refs join by name; `table_names` has `PRIMARY KEY (alias, file_id)`; caches are keyed by content hash. Related: `../components/store.md`, `../components/indexer.md`, `../terms/symbol.md`, `../terms/ref.md`, `../terms/retrieval.md`.

- [ ] **Step 2: Lint**: `bun knowledge/lint.ts --fix && bun knowledge/lint.ts --check` — Expected: 0 errors; E6 for links to Task 9–11 files is not allowed, so link only to files that exist at this point (`terms/*`, these four) and add the remaining Related links in Task 11's final pass. Add a log line.

- [ ] **Step 3: Commit**

```bash
git add -A knowledge/components knowledge/schemas knowledge/log.md knowledge/index.md
git commit -m "docs(knowledge): indexer, store, extraction and the index tables

Co-Authored-By: Claude Fable 5.1 <noreply@anthropic.com>"
```

---

### Task 9: Components, wave B: ranking, map, knowledge layer, journeys

**Files:**
- Create: `knowledge/components/ranking.md`, `map.md`, `knowledge-layer.md`, `journeys.md`
- Modify: indexes, `knowledge/log.md`

- [ ] **Step 1: Write the four concepts** (`status: draft`), facts checked against the resource:

`components/ranking.md` (`resource: crates/singularrag-core/src/rank.rs`; sources `crates/singularrag-core/src/graph.rs`, `crates/singularrag-core/src/tokens.rs`). Responsibility: score every symbol for a query within a budget. Interface: `rank_symbols` and the `ScoredSymbol` fields. The pipeline: query terms (`query_terms`, stopwords), FTS over `symbols_fts` (name, name_tokens, signature, path) and `sections_fts` bodies, personalised PageRank over the refs graph, knowledge seeds (semantic from the query embedding, entity mentions, `implements` with `IMPLEMENTS_BOOST`), pins and excludes from `map.toml`, reasons recorded per item. Invariants: deterministic for a fixed index and query when seeds are off; `--no-models` only withholds the semantic seed; tests never served (the rule from the eval README). Related: `../components/map.md`, `../components/knowledge-layer.md`, `../schemas/map-toml.md`, `../terms/seed.md`, `../terms/budget.md`, `../terms/reason.md`.

`components/map.md` (`resource: crates/singularrag-core/src/map.rs`; sources `crates/singularrag-core/src/engine.rs`). Responsibility: render ranked symbols into the budgeted `repo_map` text and record the retrieval. The header line segments (index version, HEAD, freshness, retrieval id, `entities: N pending`, `models: unavailable`), the `path:  ← referrers` file headers, notes under headers and rows, the footer (`N of M symbols shown · cut · recorded`), `fit` against the budget, `DEFAULT_BUDGET` and `clamp_budget`. Invariants: no body text, comment or string reaches the agent (signatures are cut); the map text carries no reasons; every served and cut item is recorded. Related: `../components/ranking.md`, `../interfaces/mcp-tools.md`, `../terms/budget.md`, `../terms/freshness.md`, `../terms/retrieval.md`.

`components/knowledge-layer.md` (`resource: crates/singularrag-core/src/knowledge.rs`; sources `crates/singularrag-core/src/models.rs`, `docs/superpowers/specs/2026-09-23-singularrag-knowledge-design.md`). Responsibility: extract entities, relations and steps from document sections with the local model and embed sections. Interface: the tick (`tick`, `TICK_TIMEOUT` 120 s), `queue_section`, `load_extraction_json`, `norm_name`, `failed_sections`. The queue: `extract_queue` rows with `stage` 0 (entities) and 1 (steps), `attempts`, `claimed_at_ms` with `CLAIM_STALE_MS` 600 s; per-request failures (not JSON, timeout, HTTP 5xx) cost an attempt; `squeeze_ws`; immediate re-ticks while progressing; caches by content hash; the models (`qwen2.5:7b-instruct`, `nomic-embed-text`, configurable in `workspace.toml [models]`, `SINGULARRAG_OLLAMA_URL`); `api` keys refused. Invariants: a `process` entity upgrades a stored `concept`; a steps answer's process name wins; extraction never runs in `eval` or `walk`, only in `serve` and `mcp`; nothing leaves the machine. Related: `../components/journeys.md`, `../components/store.md`, `../runbooks/re-extract-a-corpus.md`, `../terms/section.md`, `../terms/seed.md`.

`components/journeys.md` (`resource: crates/singularrag-core/src/journeys.rs`; sources `docs/superpowers/specs/2026-09-24-singularrag-journeys-design.md`). Responsibility: processes as ordered steps with roles and systems, linked to code. Interface: `apply_steps`, `steps_for_process`, `process_steps`, `implemented_by`, `render_steps`, `load_code_index`. Rules: the steps prompt runs only for a section with a `process` entity; `implemented_by` = the section's own code mentions, then system names matched by token window against symbol name and file-stem tokens (`normalise_system`, `MIN_SYSTEM_CHARS` 3), ranked by referrers then path then name, capped at `LINK_LIMIT` 3; served by `entities` and `GET /api/processes`. Related: `../components/knowledge-layer.md`, `../interfaces/http-api.md`, `../terms/step.md`, `../terms/hop.md`.

- [ ] **Step 2: Lint** (`--fix`, `--check`), 0 errors, log line, commit:

```bash
git add -A knowledge/components knowledge/log.md knowledge/index.md
git commit -m "docs(knowledge): ranking, map, the knowledge layer and journeys

Co-Authored-By: Claude Fable 5.1 <noreply@anthropic.com>"
```

---

### Task 10: Interfaces and the two config schemas, plus the generated CLI reference

**Files:**
- Create: `knowledge/interfaces/mcp-tools.md`, `knowledge/interfaces/http-api.md`, `knowledge/schemas/map-toml.md`, `knowledge/schemas/workspace-toml.md`
- Generate: `knowledge/interfaces/cli.md` (via `bun knowledge/gen-cli.ts target/debug/singularrag` after `cargo build -p singularrag`)
- Modify: `.github/workflows/ci.yml` (remove the `if: hashFiles(...)` guard), indexes, `knowledge/log.md`

- [ ] **Step 1: Write the four concepts** (`status: draft`), facts checked against the resources:

`interfaces/mcp-tools.md` (`resource: crates/singularrag/src/mcp/server.rs`; sources `crates/singularrag/tests/mcp.rs`, `crates/singularrag/src/actor.rs`). Contract: the six tools with arguments and what they return (`repo_map` with `query`, `budget_tokens`, `focus`; `find_symbol`; `trace_path`; `changed` with optional `base`; `annotate` with `path`, optional `symbol`, `text`; `entities` with `query` or `entity`, `limit`), the `INSTRUCTIONS` text and the byte-identical copies in the tests, the actor that serialises index access, the hook (`singularrag hook read|map`) and `init`. Example: one `repo_map` call and the trimmed map text from the README's former "What the agent sees". Invariants: frozen (bug fixes, no features, per the walks design); `limit_n` clamped; a tool call may wait for one in-flight extraction tick. Related: `../components/map.md`, `../decisions/the-person-is-the-user.md`, `cli.md`, `../terms/retrieval.md`.

`interfaces/http-api.md` (`resource: crates/singularrag/src/serve/mod.rs`; sources `crates/singularrag/src/serve/routes.rs`, `crates/singularrag/src/serve/queries.rs`). Contract: every route under `/api` with method, query parameters and payload shape (`status`, `retrievals`, `retrievals/{id}`, `tree`, `skipped`, `entities`, `entities/search?q=`, `entities/{id}`, `processes?q=&role=&offset=&limit=`, `map` GET/PUT with the compare-and-swap `version`, `graph`, `blast`, `query` POST, `events` SSE), localhost binding, the per-run token in the URL fragment, `--port`, `--no-open`. Example: `GET /api/tree` with a trimmed JSON excerpt (a column symbol with `refs`). Related: `../components/map.md`, `../components/journeys.md`, `../schemas/map-toml.md`, `../terms/retrieval.md`.

`schemas/map-toml.md` (`resource: crates/singularrag-core/src/config.rs`). Shape: `pin` (path, optional symbol), `exclude`, `note` (path, symbol, text, `by = "agent"`, session, at), `boundary` (name, paths), `deny.extra_patterns`; lives at `.singularrag/map.toml`, meant to be committed; written in place with `toml_edit` so comments survive; the UI and `annotate` write it; the ranking reads it. Invariants: compare-and-swap on the file's mtime (`version`) between UI and tool writes. Related: `../components/ranking.md`, `../interfaces/http-api.md`, `../interfaces/mcp-tools.md`.

`schemas/workspace-toml.md` (`resource: crates/singularrag-core/src/workspace.rs`; sources `crates/singularrag-core/src/models.rs`). Shape: `[[root]]` with `name` (`[A-Za-z0-9_-]`, unique, no root contains another) and `path` (relative to the workspace dir or absolute); `[models]` with `ollama`, `embed`, `extract`; `api` refused. Paths become `<name>/<relative>` everywhere when the workspace is named. Related: `../components/indexer.md`, `../components/knowledge-layer.md`.

- [ ] **Step 2: Generate the CLI reference**: `cargo build -p singularrag && bun knowledge/gen-cli.ts target/debug/singularrag` → `knowledge/interfaces/cli.md`. Remove the `if: hashFiles('knowledge/interfaces/cli.md') != ''` guard from the CI step.

- [ ] **Step 3: Lint**: `bun knowledge/lint.ts --fix && bun knowledge/lint.ts --check --with-binary target/debug/singularrag` — Expected: 0 errors. Log line. Commit:

```bash
git add -A knowledge/interfaces knowledge/schemas knowledge/log.md knowledge/index.md .github/workflows/ci.yml
git commit -m "docs(knowledge): the six MCP tools, the HTTP API, map.toml and workspace.toml; generated CLI reference

Co-Authored-By: Claude Fable 5.1 <noreply@anthropic.com>"
```

---

### Task 11: Walks, runbooks, decisions, and the final linking pass

**Files:**
- Create: `knowledge/components/walks.md`, `knowledge/runbooks/run-the-walks.md`, `knowledge/runbooks/re-extract-a-corpus.md`, `knowledge/runbooks/pin-a-corpus.md`, `knowledge/decisions/the-person-is-the-user.md`, `knowledge/decisions/tables-as-symbols.md`, `knowledge/decisions/per-file-vocabulary-stamp.md`
- Modify: every earlier concept's `## Related` (add the links deferred in Tasks 7–9), indexes, `knowledge/log.md`

- [ ] **Step 1: Write the seven concepts** (`status: draft`):

`components/walks.md` (`resource: crates/singularrag/src/walk.rs`; sources `crates/singularrag-core/src/walks.rs`, `docs/superpowers/specs/2026-10-12-singularrag-walks-design.md`). The four kinds and what each grades (`locate`: a gold key among the served items at the budget; `process`: a process whose steps cite gold, with optional `role`, `step_text`, `implemented_by`; `connection`: BFS from an entity (name only, no model) through mentions and relations, or from a symbol through blast radius, to `hops`; `change`: apply a patch, the `changed` list must hold every gold key, revert from `git status --porcelain -z`, refuse a dirty tree or a non-toplevel corpus), budget precedence (walk > `--budget` > file > default), the report format and footers, the corpora and their pins (hono `098e119`, singularrag-pinned `0c2ed54`, handbook-corpus `7cf88f9`, umami `ec0ff50`). Invariants: a pass means the data the UI renders contains the answer; never run change walks against a working repository; the gate rule (spec §5). Related: `../runbooks/run-the-walks.md`, `../decisions/the-person-is-the-user.md`, `../terms/hop.md`, `../terms/budget.md`.

`runbooks/run-the-walks.md`: When (per release, after a change to ranking, extraction or the knowledge layer); Steps (the four commands from the eval README recipe, absolute corpus paths, `--budget 2048|4096`, with and without `--no-models`; `git -C <corpus> status --porcelain` empty before and after); Checks (footers per kind, compare with the latest table in `eval/README.md`, no walk that passed still fails). Related: `../components/walks.md`, `pin-a-corpus.md`, `re-extract-a-corpus.md`.

`runbooks/re-extract-a-corpus.md`: When (after a store version bump that pre-dates cache preservation, or a wiped `.singularrag/`); Steps (`singularrag --repo <corpus> doctor` shows pending; `singularrag --repo <corpus> serve --no-open` left running; `doctor` until `pending: 0` or only failed rows; roughly 2 sections a minute per corpus on a 7B model, slower when two corpora share Ollama); Checks (`doctor`, entity and step counts in sqlite, the walks). Related: `../components/knowledge-layer.md`, `../components/store.md`.

`runbooks/pin-a-corpus.md`: When (adding a walk or eval corpus); Steps (clone outside the repository, `git checkout <sha>`, `echo ".singularrag/" >> .git/info/exclude`, `singularrag --repo <corpus> index`, verify golds with the `sqlite3` query over `symbols` joined to `files`, write the walk file header with the pin, generate change patches with `git diff` and restore the checkout); Checks (`git status --porcelain` empty, every gold exists). Related: `../components/walks.md`, `run-the-walks.md`.

`decisions/the-person-is-the-user.md` (`resource: docs/superpowers/specs/2026-10-12-singularrag-walks-design.md#1-product-statement`; sources `eval/README.md#tier-two`). Decision: singularrag is judged by walks a person would take through the UI; the agent tools are frozen; tier two is retired as a gate. Context: five tier-two runs on three corpora, the agent with grep did not need the map. Alternatives: keep optimising the agent side; both as gates. Consequences: new sources ship with walks; tool descriptions change only to shrink. Related: `../components/walks.md`, `../interfaces/mcp-tools.md`.

`decisions/tables-as-symbols.md` (`resource: docs/superpowers/specs/2026-10-15-singularrag-schema-design.md#context`). Decision: tables and columns are symbols (kinds `table`, `column`), not entities. Context, Alternatives (entities; both), Consequences (one code path; no per-table map node; Journeys reach tables by name matching). Related: `../components/extraction.md`, `../components/indexer.md`.

`decisions/per-file-vocabulary-stamp.md` (`resource: docs/superpowers/specs/2026-10-15-singularrag-schema-design.md#3-links`). Decision: every indexed file carries the vocabulary hash it used; a code file is re-indexed when its stamp differs. Context (a run-level meta was quadratic on deadline drains or unsafe); Alternatives; Consequences (a vocabulary change costs one re-index of code files; skipped files are never forced). Related: `../components/indexer.md`, `../schemas/index-tables.md`.

- [ ] **Step 2: The linking pass.** Add to every Task 7–9 concept's `## Related` the links deferred because the target did not exist yet (the lists in Tasks 7–9 name them). Then `bun knowledge/lint.ts --fix && bun knowledge/lint.ts --check --with-binary target/debug/singularrag` — Expected: `26 concepts, 0 errors` and no W2 warnings (every concept is linked from somewhere) and no W5 (every Component has Related links). Update the root index's "start here" paragraph if any slug changed. Log line: `- 2026-10-30 first wave complete: 26 concepts, all draft`.

- [ ] **Step 3: Prove the gate once locally**: break one thing on purpose (rename a required heading in `terms/run.md`'s real counterpart, `knowledge/terms/seed.md`), run `bun knowledge/lint.ts --check` — Expected: exit 1 with one E7; restore the file; run again — Expected: exit 0.

- [ ] **Step 4: Commit**

```bash
git add -A knowledge AGENTS.md
git commit -m "docs(knowledge): walks, three runbooks, three decisions, and the linking pass; first wave complete

Co-Authored-By: Claude Fable 5.1 <noreply@anthropic.com>"
```

---

## Self-review

**Spec coverage.** §1 tree: Tasks 1 (lint, fixtures), 5 (gen-cli), 6 (root index, log, directories). §2 taxonomy: `TYPES`/`DIRS`/`DIR_OF_TYPE` (Task 1) and the six example concepts exist by Task 11. §3 frontmatter: `checkStructure` (Task 1), `repoPaths`/`checkPaths` (Task 2), `generated` exemption (Task 1), staleness (Task 4). §4 conventions: naming and links (Task 2 checks), headings (Task 1), indexes and log (Task 3), generated content (Tasks 3, 5), tone (a constraint on Tasks 7–11). §5 exclusions and discovery: README shrink and AGENTS.md (Task 6). §6 validation: E1–E9 across Tasks 1–4, E10 for the generated CLI (Task 5; the design called it part of `--with-binary`), W1–W5 (Tasks 2, 4), CI (Task 6, guard removed in Task 10). §7 seeds: Tasks 7–11 cover all fifteen plus the ten Terms and `cli.md`. §8 phase-2 contract: documentation only, carried by the design. §9 testing: fixture tests per error class (Tasks 1–5), idempotence (Task 3), staleness against a real temp repo (Task 4), the fake binary (Task 5), the local gate proof (Task 11). The design's `package.json`/`yaml` dependency is replaced by `Bun.YAML` and amended in Task 1.

**Placeholder scan.** The concept tasks (7–11) give each file its resource, sources, headings and the facts to state; the prose itself is the implementer's, checked against the code, which is the nature of documentation work and is bounded by the lint and the reviewer. No "TBD", no "similar to".

**Type consistency.** `lint(bundleDir, repoRoot, opts)` and `LintResult` are used identically in all tests; `Finding.code` strings E1–E10, W1–W5 match between implementation and tests; `generateIndexes` output format matches the Task 3 expectations (`# Heading`, blank, description, blank, bullets); `generateCli(binary, at)` signature matches Task 5's lint import; `GENERATED_MARK` is shared.

**Review Focus.** 1 → Task 4 `a_same_day_later_commit_is_stale`; 2 → Task 1 `fixtures_are_not_concepts`; 3 → Task 2 `links_with_fragments_and_dot_prefixes_resolve`; 4 → Task 3 `fix_is_idempotent`; 5 → Task 5 `a_missing_binary_is_an_error_not_a_skip`.
