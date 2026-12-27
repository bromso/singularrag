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

/** An ISO date or instant from a frontmatter value (YAML may hand back a string or a Date), else null. */
export function isoDate(v: unknown): string | null {
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v.toISOString();
  return typeof v === "string" && /^\d{4}-\d{2}-\d{2}(T[\d:.]+(Z|[+-]\d{2}:\d{2}))?$/.test(v) ? v : null;
}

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
      const ok = v && typeof v === "object" && typeof (v as any).by === "string" && isoDate((v as any).at) !== null;
      if (!ok) f("E4", "each verified entry needs `by` and an ISO date `at`");
    }
  }
  if (NEEDS_RESOURCE.has(type) && typeof c.fm.resource !== "string") f("E5", `a ${type} needs a \`resource\` path`);
  // A concept whose type and directory disagree is already E2; which of the two is wrong decides the headings.
  const required = DIR_OF_TYPE[type] === c.dir ? TYPE_HEADINGS[type] : [];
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
