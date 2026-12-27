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
  prose: string; // the body without fenced code blocks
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

export function splitFrontmatter(source: string): { fm: Record<string, unknown> | null; body: string; error?: string } {
  const text = source.replaceAll("\r\n", "\n");
  if (!text.startsWith("---\n")) return { fm: null, body: text, error: "no frontmatter block" };
  // Search from the opening fence's newline, so an empty block closes; the closing fence may end the file.
  const close = /\n---(?:\n|$)/.exec(text.slice(3));
  if (!close) return { fm: null, body: text, error: "unterminated frontmatter block" };
  const raw = text.slice(4, 3 + close.index);
  const body = text.slice(3 + close.index + close[0].length);
  try {
    const fm = Bun.YAML.parse(raw);
    if (fm === null || typeof fm !== "object" || Array.isArray(fm)) return { fm: null, body, error: "frontmatter is not a mapping" };
    return { fm: fm as Record<string, unknown>, body };
  } catch (e) {
    return { fm: null, body: text, error: `frontmatter does not parse: ${(e as Error).message}` };
  }
}

/** The body without its fenced code blocks: what is inside a fence is not a heading or a link. */
function stripFences(body: string): string {
  let open: string | null = null;
  const out: string[] = [];
  for (const line of body.split("\n")) {
    const m = /^\s*(`{3,}|~{3,})(.*)$/.exec(line);
    if (open) {
      if (m && m[1].startsWith(open) && m[2].trim() === "") open = null;
    } else if (m && !(m[1][0] === "`" && m[2].includes("`"))) {
      open = m[1];
    } else {
      out.push(line);
    }
  }
  return out.join("\n");
}

const LINK_RE = /\[[^\]]*\]\(([^)\s]+)\)/g;

export function readConcept(bundleDir: string, file: string): { concept: Concept | null; error?: Finding } {
  const text = readFileSync(join(bundleDir, file), "utf8");
  const { fm, body, error } = splitFrontmatter(text);
  if (!fm) return { concept: null, error: { code: "E1", file, message: error! } };
  if (typeof fm.description === "string") fm.description = fm.description.replace(/\n$/, ""); // block scalars keep one
  const prose = stripFences(body);
  const headings = prose.split("\n").filter((l) => l.startsWith("## ")).map((l) => l.trimEnd());
  const links: string[] = [];
  for (const m of prose.matchAll(LINK_RE)) {
    const t = m[1];
    if (/^[a-z]+:/i.test(t)) continue; // URLs are not concept links
    links.push(t);
  }
  const dir = file.includes("/") ? file.split("/")[0] : "";
  return { concept: { file, dir, fm, body, prose, headings, links } };
}

/** An ISO date or instant from a frontmatter value (YAML may hand back a string or a Date), else null. */
export function isoDate(v: unknown): string | null {
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v.toISOString();
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}(T[\d:.]+(Z|[+-]\d{2}:\d{2}))?$/.test(v)) return null;
  // The day must round-trip: Date accepts 2026-02-31 and rolls it into March.
  const day = new Date(`${v.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(day.getTime()) || day.toISOString().slice(0, 10) !== v.slice(0, 10)) return null;
  return Number.isNaN(Date.parse(v)) ? null : v;
}

const isText = (v: unknown): v is string => typeof v === "string" && v.trim() !== "";
/** A `verified` entry or a `generated` stamp: a mapping with `by` and a date `at`. */
const isStamp = (v: unknown) =>
  typeof v === "object" && v !== null && !Array.isArray(v) && isText((v as any).by) && isoDate((v as any).at) !== null;

function checkStructure(c: Concept, errors: Finding[]) {
  const f = (code: string, message: string) => errors.push({ code, file: c.file, message });
  for (const k of ["type", "title", "description", "status"]) {
    const v = c.fm[k];
    if (v === undefined || v === null) f("E1", `missing required key \`${k}\``);
    else if (!isText(v)) f("E1", `\`${k}\` must be a non-empty string`);
  }
  // A value that failed the check above reads as absent from here on: one finding, not two.
  const text = (k: string) => (isText(c.fm[k]) ? (c.fm[k] as string) : "");
  const type = text("type");
  if (type) {
    if (!(TYPES as readonly string[]).includes(type)) f("E2", `type \`${type}\` is not one of ${TYPES.join(", ")}`);
    else if (!(DIRS as readonly string[]).includes(c.dir)) f("E2", `concept outside the six directories (${c.dir ? `in \`${c.dir}\`` : "at the bundle root"})`);
    else if (DIR_OF_TYPE[type] !== c.dir) f("E2", `type \`${type}\` belongs in \`${DIR_OF_TYPE[type]}/\`, not \`${c.dir}/\``);
  }
  const d = text("description");
  if (d.includes("\n") || d.length > DESCRIPTION_MAX) f("E3", `description must be one line of at most ${DESCRIPTION_MAX} characters`);
  const status = text("status");
  if (status && !STATUSES.has(status)) f("E1", `status \`${status}\` is not draft, stable or deprecated`);
  const verified = c.fm.verified;
  if (verified !== undefined && !Array.isArray(verified)) f("E4", "`verified` must be a list");
  else {
    if (status === "stable" && !isStamp(c.fm.generated) && !verified?.length) f("E4", "a stable concept needs at least one verified entry");
    for (const v of verified ?? []) if (!isStamp(v)) f("E4", "each verified entry needs `by` and an ISO date `at`");
  }
  if (c.fm.resource === undefined) {
    if (NEEDS_RESOURCE.has(type)) f("E5", `a ${type} needs a \`resource\` path`);
  } else if (!isText(c.fm.resource)) f("E5", "`resource` must be a non-empty path");
  // A concept whose type and directory disagree is already E2; which of the two is wrong decides the headings.
  const required = DIR_OF_TYPE[type] === c.dir ? TYPE_HEADINGS[type] : [];
  for (const h of required) if (!c.headings.includes(h)) f("E7", `missing heading \`${h}\``);
  if (c.prose.split("\n").some((l) => /^# /.test(l))) f("E7", "no H1 in the body; `title` is the H1");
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
    else if (argv[i] === "--with-binary") {
      o.binary = argv[++i];
      if (!o.binary || o.binary.startsWith("--")) throw new Error("--with-binary needs a path");
    }
    else throw new Error(`unknown argument ${argv[i]}`);
  }
  return o;
}

if (import.meta.main) {
  let args: ReturnType<typeof parseArgs>;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (e) {
    console.error(`${(e as Error).message}; usage: bun knowledge/lint.ts [--fix] [--check] [--with-binary <path>]`);
    process.exit(2);
  }
  const bundleDir = import.meta.dir;
  const repoRoot = resolve(bundleDir, "..");
  const r = await lint(bundleDir, repoRoot, { binary: args.binary });
  for (const w of r.warnings) console.log(`warning ${w.code} ${w.file}: ${w.message}`);
  for (const e of r.errors) console.log(`error ${e.code} ${e.file}: ${e.message}`);
  console.log(`${r.concepts.length} concepts, ${r.errors.length} errors, ${r.warnings.length} warnings`);
  process.exit(r.errors.length ? 1 : 0);
}
