#!/usr/bin/env bun
// The knowledge bundle's lint (design §6): conformance errors, warnings, generated indexes.
// Run: bun knowledge/lint.ts [--fix] [--check] [--with-binary <path>]

import { readFileSync, existsSync, writeFileSync, statSync, readdirSync, mkdirSync } from "node:fs";
import { join, dirname, resolve, posix } from "node:path";
import { generateCli } from "./gen-cli";

export type Finding = { code: string; file: string; message: string };
export type Concept = {
  file: string; // bundle-relative, posix
  dir: string; // first path segment
  fm: Record<string, unknown>;
  body: string;
  prose: string; // the body with fenced code blocks blanked
  headings: string[]; // "## X" lines, verbatim
  links: string[]; // relative link targets as written
};
export type LintResult = { errors: Finding[]; warnings: Finding[]; indexes: Map<string, string>; concepts: Concept[] };
export type LintOptions = {
  now?: Date;
  /** `%cI` of the last commit touching a repo-relative path, or null when unknown. */
  gitDate?: (repoPath: string) => Promise<string | null>;
  /** Whether a repo-relative path has modified or staged changes. */
  gitDirty?: (repoPath: string) => Promise<boolean>;
  /** `%cI` of the commit that added a repo-relative path; a `gitDate` double stands in for it too. */
  gitFirst?: (repoPath: string) => Promise<string | null>;
  /** Whether git tracks a repo-relative path; a `gitDate` double alone makes every path tracked. */
  gitTracked?: (repoPath: string) => Promise<boolean>;
  binary?: string;
  /** How long one `--help` run of the binary may take; the generator's default when unset. */
  binaryTimeoutMs?: number;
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
/** The only files that may carry `generated`: each is compared with what generates it, not with a date. */
export const GENERATED_FILES = ["interfaces/cli.md"];
const NEEDS_RESOURCE = new Set(["Component", "Schema", "Interface", "Decision"]);
const STATUSES = new Set(["draft", "stable", "deprecated"]);
const RESERVED = new Set(["index.md", "log.md"]);
const IGNORED_DIRS = new Set(["__fixtures__", "node_modules"]);
/** The bundle's own code, at its root: the only files in it that are not Markdown. */
const TOOLING = new Set(["lint.ts", "lint.test.ts", "gen-cli.ts", "gen-cli.test.ts"]);
export const DESCRIPTION_MAX = 160;
const KEBAB_FILE = /^[a-z0-9]+(-[a-z0-9]+)*\.md$/;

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

/** Files the bundle does not hold: anything but Markdown, and reserved names where they mean nothing. */
function checkFiles(bundleDir: string, errors: Finding[]) {
  for (const p of [...new Bun.Glob("**/*").scanSync({ cwd: bundleDir, dot: true })].sort()) {
    const file = p.split("\\").join("/");
    if (file.split("/").some((s) => IGNORED_DIRS.has(s)) || TOOLING.has(file)) continue;
    const name = posix.basename(file);
    const dir = posix.dirname(file);
    if (name === ".DS_Store") continue; // Finder writes one into any folder it opens
    const f = (message: string) => errors.push({ code: "E2", file, message });
    if (!name.endsWith(".md")) f("only Markdown concepts live in the bundle");
    else if (name === "log.md" && dir !== ".") f("`log.md` belongs at the bundle root only");
    else if (name === "index.md" && dir !== "." && !(DIRS as readonly string[]).includes(dir)) {
      f("`index.md` belongs at the bundle root and in the six directories only");
    }
  }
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

/** The body with its fenced code blocks blanked: what is inside a fence is not a heading or a link. */
function stripFences(body: string): string {
  let open: string | null = null;
  const out: string[] = [];
  for (const line of body.split("\n")) {
    const m = /^\s*(`{3,}|~{3,})(.*)$/.exec(line);
    let fenced = true;
    if (open) {
      if (m && m[1].startsWith(open) && m[2].trim() === "") open = null;
    } else if (m && !(m[1][0] === "`" && m[2].includes("`"))) {
      open = m[1];
    } else {
      fenced = false;
    }
    out.push(fenced ? "" : line);
  }
  return out.join("\n");
}

// What follows an inline link's text: the target, bare or in angle brackets, then an optional title.
const TARGET_RE = /\(\s*(<[^<>\n]*>|[^)\s]+)(?:\s+(?:"[^"]*"|'[^']*'|\([^()]*\)))?\s*\)/y;
// Reference style, which the lint does not resolve: `[x][y]`, or a `[y]: target` line. Footnotes are neither.
const REFERENCE_USE_RE = /\[(?!\^)[^\]\n]+\]\[(?!\^)[^\]\n]*\]/;
const REFERENCE_DEF_RE = /^ {0,3}\[(?!\^)[^\]\n]+\]:[ \t]*(?:<[^<>\n]*>|\S+)(?:[ \t]+(?:"[^"\n]*"|'[^'\n]*'|\([^()\n]*\)))?[ \t]*$/m;
// A backtick run closed by a run of the same length, within one paragraph.
const CODE_SPAN_RE = /(?<![`\\])(`+)(?!`)(?:(?!\n[ \t]*\n)[\s\S])*?(?<!`)\1(?!`)/g;

const stripCode = (prose: string) => prose.replace(CODE_SPAN_RE, "");

/** The relative link targets in unfenced Markdown, without angle brackets or titles. */
function linksIn(prose: string): string[] {
  const targets: string[] = [];
  // Per paragraph, count the open brackets: a text may hold brackets of its own, or an image.
  for (const text of stripCode(prose).split(/\n[ \t]*\n/)) {
    let open = 0;
    for (let i = 0; i < text.length; i++) {
      if (text[i] === "\\") i++;
      else if (text[i] === "[") open++;
      else if (text[i] === "]" && open > 0) {
        open--;
        TARGET_RE.lastIndex = i + 1;
        const m = TARGET_RE.exec(text);
        if (!m) continue;
        targets.push(m[1].replace(/^<(.*)>$/, "$1"));
        i = TARGET_RE.lastIndex - 1;
      }
    }
  }
  return targets.filter((t) => !/^[a-z]+:/i.test(t)); // URLs are not concept links
}

export function readConcept(bundleDir: string, file: string): { concept: Concept | null; error?: Finding } {
  const text = readFileSync(join(bundleDir, file), "utf8");
  const { fm, body, error } = splitFrontmatter(text);
  if (!fm) return { concept: null, error: { code: "E1", file, message: error! } };
  if (typeof fm.description === "string") fm.description = fm.description.replace(/\n$/, ""); // block scalars keep one
  const prose = stripFences(body);
  const headings = prose.split("\n").filter((l) => l.startsWith("## ")).map((l) => l.trimEnd());
  const dir = file.includes("/") ? file.split("/")[0] : "";
  return { concept: { file, dir, fm, body, prose, headings, links: linksIn(prose) } };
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
const fitsOneLine = (description: string) => !description.includes("\n") && description.length <= DESCRIPTION_MAX;
/** A `verified` entry or a `generated` stamp: a mapping with `by` and a date `at`. */
const isStamp = (v: unknown) =>
  typeof v === "object" && v !== null && !Array.isArray(v) && isText((v as any).by) && isoDate((v as any).at) !== null;

const isGenerated = (c: Concept) => GENERATED_FILES.includes(c.file) && isStamp(c.fm.generated);

/** A section as written, from its heading to the next `## `; `from` picks the text, fences kept or blanked. */
function section(c: Concept, heading: string, from: "body" | "prose" = "body"): string {
  const lines = c.prose.split("\n"); // line for line with the body, so a heading inside a fence ends nothing
  const start = lines.findIndex((l) => l.trimEnd() === heading);
  if (start < 0) return "";
  const end = lines.findIndex((l, i) => i > start && l.startsWith("## "));
  return c[from].split("\n").slice(start + 1, end < 0 ? undefined : end).join("\n");
}

function checkStructure(c: Concept, now: Date, errors: Finding[]) {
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
  if (d && !fitsOneLine(d)) f("E3", `description must be one line of at most ${DESCRIPTION_MAX} characters`);
  const status = text("status");
  if (status && !STATUSES.has(status)) f("E1", `status \`${status}\` is not draft, stable or deprecated`);
  const verified = c.fm.verified;
  const mayBeGenerated = GENERATED_FILES.includes(c.file);
  const badStamp = mayBeGenerated && c.fm.generated !== undefined && !isStamp(c.fm.generated);
  if (c.fm.generated !== undefined && !mayBeGenerated) {
    f("E4", `only ${GENERATED_FILES.join(", ")} may carry \`generated\`; hand-written concepts are verified by a person`);
  }
  if (badStamp) f("E4", "`generated` needs `by` and an ISO date `at`");
  if (verified !== undefined && !Array.isArray(verified)) f("E4", "`verified` must be a list");
  else {
    // A malformed stamp is one finding, not also a missing verification.
    if (status === "stable" && !isGenerated(c) && !badStamp && !verified?.length) f("E4", "a stable concept needs at least one verified entry");
    for (const v of verified ?? []) if (!isStamp(v)) f("E4", "each verified entry needs `by` and an ISO date `at`");
  }
  // A future date would keep the concept fresh whatever changes. The day of slack covers time zones.
  const stamps = [c.fm.generated, ...(Array.isArray(verified) ? verified : [])].filter(isStamp);
  for (const v of stamps) {
    const at = isoDate((v as any).at)!;
    if (Date.parse(at) - now.getTime() > DAY_MS) f("E4", `\`at: ${at}\` is in the future`);
  }
  if (c.fm.resource === undefined) {
    if (NEEDS_RESOURCE.has(type)) f("E5", `a ${type} needs a \`resource\` path`);
  } else if (!isText(c.fm.resource)) f("E5", "`resource` must be a non-empty path");
  const tags = c.fm.tags;
  if (tags !== undefined && !(Array.isArray(tags) && tags.every((t) => typeof t === "string"))) f("E1", "tags must be a list of strings");
  // A concept whose type and directory disagree is already E2; which of the two is wrong decides the headings.
  const required = DIR_OF_TYPE[type] === c.dir ? TYPE_HEADINGS[type] : [];
  for (const h of required) {
    if (!c.headings.includes(h)) f("E7", `missing heading \`${h}\``);
    else if (section(c, h).trim() === "") f("E7", `\`${h}\` section is empty`);
  }
  if (c.prose.split("\n").some((l) => /^# /.test(l))) f("E7", "no H1 in the body; `title` is the H1");
}

const sourcesOf = (c: Concept): unknown[] => (Array.isArray(c.fm.sources) ? c.fm.sources : []);
const isSource = (v: unknown): v is { resource: string } => typeof v === "object" && v !== null && isText((v as any).resource);
const tagsOf = (c: Concept) =>
  new Set((Array.isArray(c.fm.tags) ? c.fm.tags : []).filter((t): t is string => typeof t === "string"));

/** The repository paths a concept points at: `resource` and each `sources` entry that is not a web URL. */
export function repoPaths(c: Concept): string[] {
  const all = isText(c.fm.resource) ? [c.fm.resource] : [];
  for (const s of sourcesOf(c)) if (isSource(s) && !/^https?:\/\//i.test(s.resource)) all.push(s.resource);
  return all.map((p) => p.split("#")[0]);
}

/** A link target as a bundle-relative path; null when it is absolute or leaves the bundle. */
export function resolveLink(fromFile: string, target: string): string | null {
  let path = target.split("#")[0];
  if (path === "") return fromFile; // a pure fragment points at itself
  try {
    path = decodeURIComponent(path);
  } catch {
    // A stray `%` is part of the name.
  }
  if (path.startsWith("/")) return null;
  const p = posix.join(posix.dirname(fromFile), path);
  return p === ".." || p.startsWith("../") ? null : p;
}

/**
 * Whether `rel` exists under `base` with exactly this spelling: macOS ignores case and Linux CI does not,
 * so `existsSync` alone would pass here and fail there.
 */
function existsExact(base: string, rel: string): boolean {
  if (!existsSync(join(base, rel))) return false;
  let dir = base;
  for (const segment of posix.normalize(rel).split("/")) {
    if (segment === "" || segment === ".") continue;
    if (!readdirSync(dir).includes(segment)) return false;
    dir = join(dir, segment);
  }
  return true;
}

/** Whether a `resource` or `sources` path names something inside the checkout. */
function inRepository(repoRoot: string, p: string): boolean {
  const n = posix.normalize(p);
  return p !== "" && !posix.isAbsolute(p) && n !== ".." && !n.startsWith("../") && existsExact(repoRoot, p);
}

async function checkPaths(
  c: Concept,
  repoRoot: string,
  bundleDir: string,
  gitTracked: NonNullable<LintOptions["gitTracked"]>,
  errors: Finding[],
) {
  const f = (code: string, message: string) => errors.push({ code, file: c.file, message });
  const sources = c.fm.sources;
  if (sources !== undefined && (!Array.isArray(sources) || !sources.every(isSource))) {
    f("E5", "`sources` must be a list of mappings, each with a string `resource`");
  }
  for (const p of repoPaths(c)) {
    if (!inRepository(repoRoot, p)) f("E5", `path \`${p}\` does not exist in the repository`);
    else if (!(await gitTracked(p))) f("E5", `path \`${p}\` exists but is not tracked by git`);
  }
  for (const t of c.links) {
    const r = resolveLink(c.file, t);
    if (r === null) {
      f("E6", `link \`${t}\` leaves the bundle: concepts link only inside the bundle, and code is named in backticks`);
      continue;
    }
    const path = join(bundleDir, r);
    // A directory is linked with its trailing slash.
    if (!existsExact(bundleDir, r) || (!r.endsWith("/") && statSync(path).isDirectory())) f("E6", `link \`${t}\` does not resolve (${r})`);
  }
}

const DAY_MS = 86_400_000;

/** The environment without `GIT_*`: git is addressed by `cwd`, not by what a hook's `GIT_DIR` points at. */
const gitEnv = () => Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("GIT_")));

/** The output of a git command, or null when git fails. */
function git(repoRoot: string, args: string[]): string | null {
  try {
    const flags = ["--no-optional-locks", "--literal-pathspecs"];
    const r = Bun.spawnSync(["git", ...flags, ...args], { cwd: repoRoot, env: gitEnv(), stdout: "pipe", stderr: "pipe" });
    return r.exitCode === 0 ? r.stdout.toString() : null;
  } catch {
    return null; // no git to run
  }
}

/** Committer dates (`%cI`) of the commits touching a path, newest first. */
function commitDates(repoRoot: string, args: string[]): string[] {
  const out = git(repoRoot, ["log", "--no-show-signature", "--format=%cI", ...args]);
  return out?.split("\n").filter((l) => l !== "") ?? [];
}

export async function gitLastCommit(repoRoot: string, repoPath: string): Promise<string | null> {
  return commitDates(repoRoot, ["-1", "--", repoPath])[0] ?? null;
}

export async function gitFirstCommit(repoRoot: string, repoPath: string): Promise<string | null> {
  return commitDates(repoRoot, ["--diff-filter=A", "--", repoPath]).at(-1) ?? null;
}

/** Modified or staged; an untracked file has no history to be stale against. */
export async function gitHasChanges(repoRoot: string, repoPath: string): Promise<boolean> {
  const out = git(repoRoot, ["status", "--porcelain", "--", repoPath]);
  return out?.split("\n").some((l) => l !== "" && !l.startsWith("??")) ?? false;
}

/** Whether git tracks a file, or any file under a directory. Without a repository nothing can be missing from it. */
export async function gitIsTracked(repoRoot: string, repoPath: string): Promise<boolean> {
  if (git(repoRoot, ["ls-files", "--error-unmatch", "--", repoPath]) !== null) return true;
  return git(repoRoot, ["rev-parse", "--is-inside-work-tree"]) === null;
}

/** The calendar date in this machine's time zone, as `%cI` would write it for a commit made now. */
const localDay = (d: Date) =>
  [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, "0")).join("-");

/** Each `verified.at`. */
function verifications(c: Concept): string[] {
  const stamps = Array.isArray(c.fm.verified) ? c.fm.verified : [];
  return stamps.filter(isStamp).map((v: any) => isoDate(v.at)!);
}

/** A date-only verification covers its whole day where the change was committed; an instant, up to itself. */
const covers = (at: string, change: { day: string; instant: number }) =>
  at.length === 10 ? change.day <= at : change.instant <= Date.parse(at);

async function checkStale(
  c: Concept,
  repoRoot: string,
  now: Date,
  gitDate: NonNullable<LintOptions["gitDate"]>,
  gitDirty: NonNullable<LintOptions["gitDirty"]>,
  errors: Finding[],
) {
  // A generated concept's truth is the `--with-binary` comparison, not a date.
  if (c.fm.status !== "stable" || isGenerated(c)) return;
  const dates = verifications(c);
  if (!dates.length) return; // E4 already reported
  const newest = dates.reduce((a, b) => (Date.parse(b) > Date.parse(a) ? b : a));
  for (const p of new Set(repoPaths(c))) {
    if (!inRepository(repoRoot, p)) continue; // E5 already reported
    let change: { day: string; instant: number };
    let what: string;
    if (await gitDirty(p)) {
      change = { day: localDay(now), instant: now.getTime() };
      what = `has uncommitted changes, counted as changed today (${change.day}),`;
    } else {
      const iso = await gitDate(p);
      if (!iso) continue;
      change = { day: iso.slice(0, 10), instant: Date.parse(iso) };
      what = `changed in a commit dated ${newest.length === 10 ? change.day : iso},`;
    }
    // Any entry that covers the change will do, not only the newest: a date-only entry can cover a commit
    // that a later instant on the same day does not.
    if (dates.some((at) => covers(at, change))) continue;
    const message = `stale: \`${p}\` ${what} after the last verification (${newest}); add a \`verified\` entry after re-reading the concept, or set \`status: draft\``;
    errors.push({ code: "E9", file: c.file, message });
  }
}

async function checkWarnings(
  concepts: Concept[],
  now: Date,
  firstCommit: (c: Concept) => Promise<string | null>,
  warnings: Finding[],
) {
  const tagCount = new Map<string, number>();
  const linked = new Set<string>();
  const files = new Set(concepts.map((c) => c.file));
  for (const c of concepts) {
    for (const t of tagsOf(c)) tagCount.set(t, (tagCount.get(t) ?? 0) + 1);
    for (const l of c.links) {
      const r = resolveLink(c.file, l);
      if (r && r !== c.file) linked.add(r);
    }
  }
  for (const c of concepts) {
    const w = (code: string, message: string) => warnings.push({ code, file: c.file, message });
    for (const t of tagsOf(c)) if (tagCount.get(t) === 1) w("W1", `tag \`${t}\` is used by this concept only`);
    if (!linked.has(c.file)) w("W2", "no other concept links here");
    if (c.fm.status === "draft") {
      const verified = Array.isArray(c.fm.verified) ? c.fm.verified : [];
      let dates = verified.map((v: any) => isoDate(v?.at)).filter((d) => d !== null);
      if (!dates.length) dates = [await firstCommit(c)].filter((d) => d !== null);
      if (dates.length && now.getTime() - Math.max(...dates.map((d) => Date.parse(d))) > 90 * DAY_MS) {
        w("W3", "draft for more than 90 days");
      }
    }
    if (c.body.replace(/\n$/, "").split("\n").length > 400) w("W4", "body is over 400 lines");
    const prose = stripCode(c.prose);
    if (REFERENCE_USE_RE.test(prose) || REFERENCE_DEF_RE.test(prose)) w("W6", "reference-style link is not checked; use an inline link");
    const toConcept = (l: string) => {
      const r = resolveLink(c.file, l);
      return r !== null && r !== c.file && files.has(r);
    };
    if (c.fm.type === "Component" && !linksIn(section(c, "## Related", "prose")).some(toConcept)) {
      w("W5", "a Component should link its schemas, interfaces, decisions and terms under ## Related");
    }
  }
}

export const GENERATED_MARK = "<!-- generated -->";
const DEFAULT_HEADER = `---\nokf_version: "0.2"\n---\n# Knowledge\n\n${GENERATED_MARK}`;

/** Directory to its index heading and one-line description. */
export const DIR_TITLES: Record<string, [string, string]> = {
  components: ["Components", "The units of the architecture, one responsibility each."],
  schemas: ["Schemas", "The data shapes the code reads and writes."],
  interfaces: ["Interfaces", "What a person or an agent calls: MCP tools, CLI, HTTP routes, UI views."],
  runbooks: ["Runbooks", "Procedures with commands and the output that says they worked."],
  decisions: ["Decisions", "Rulings that constrain future work, with their reasons and costs."],
  terms: ["Terms", "The glossary the other concepts use."],
};

/** Code point order, which is UTF-8 byte order: the same on every machine, unlike `localeCompare`. */
const byCodePoint = (a: string, b: string) => Buffer.compare(Buffer.from(a), Buffer.from(b));

/** A file with LF line endings, so a CRLF checkout is not stale; null when it does not exist. */
const readIfExists = (path: string) => (existsSync(path) ? readFileSync(path, "utf8").replaceAll("\r\n", "\n") : null);

/** The lines that are the marker, outside fenced code; a header may mention it in prose or show it in a fence. */
const markerLines = (content: string) =>
  stripFences(content).split("\n").flatMap((line, i) => (line.trimEnd() === GENERATED_MARK ? [i] : []));

/** The root index up to and including its marker line, or null unless it has exactly one. */
function rootHeader(content: string | null): string | null {
  const at = content === null ? [] : markerLines(content);
  return at.length === 1 ? content!.split("\n").slice(0, at[0] + 1).join("\n") : null;
}

/** A relative path as a link target: only what would end or split the link is encoded. */
const linkTarget = (path: string) =>
  path.replace(/[ \t()<>%#?]/g, (ch) => `%${ch.charCodeAt(0).toString(16).padStart(2, "0").toUpperCase()}`);

/** Whether a concept's title and description can make an index entry. */
const listable = (c: Concept) => isText(c.fm.title) && isText(c.fm.description) && fitsOneLine(c.fm.description);

/** Bundle-relative path to full content of every index. A concept without a sound title and description is left out. */
export function generateIndexes(bundleDir: string, concepts: Concept[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const dir of DIRS) {
    const [heading, description] = DIR_TITLES[dir];
    const entries = concepts
      .filter((c) => c.dir === dir && listable(c))
      .map((c) => ({ c, title: (c.fm.title as string).replace(/\s*[\r\n]+\s*/g, " ").trim() }))
      .sort((a, b) => byCodePoint(a.title.toLowerCase(), b.title.toLowerCase()) || byCodePoint(a.c.file, b.c.file))
      .map(({ c, title }) => `* [${title.replace(/[\\[\]]/g, "\\$&")}](${linkTarget(posix.relative(dir, c.file))}) - ${c.fm.description}\n`);
    out.set(`${dir}/index.md`, `# ${heading}\n\n${description}\n${entries.length ? "\n" : ""}${entries.join("")}`);
  }
  const header = rootHeader(readIfExists(join(bundleDir, "index.md"))) ?? DEFAULT_HEADER;
  const dirs = DIRS.map((d) => `* [${DIR_TITLES[d][0]}](${d}/) - ${DIR_TITLES[d][1]}\n`);
  out.set("index.md", `${header}\n\n# Directories\n\n${dirs.join("")}`);
  return out;
}

function checkIndexes(bundleDir: string, indexes: Map<string, string>, errors: Finding[]) {
  for (const [file, want] of indexes) {
    const have = readIfExists(join(bundleDir, file));
    const f = (message: string) => errors.push({ code: "E8", file, message });
    if (file === "index.md" && have !== null && markerLines(have).length > 1) f("the root index has more than one generated marker");
    else if (file === "index.md" && rootHeader(have) === null) {
      const todo = `a hand-written header and a \`${GENERATED_MARK}\` line after it`;
      f(have === null ? `the root index.md is missing; create it with ${todo}` : `the root index.md needs ${todo}`);
    } else if (have === null) f("index.md is missing; run `bun knowledge/lint.ts --fix`");
    else if (have !== want) f("index.md differs from the generated listing; run `bun knowledge/lint.ts --fix`");
  }
}

/** Writes the indexes that differ and returns their paths. A root index without a header is the author's to write. */
function writeIndexes(bundleDir: string, indexes: Map<string, string>): string[] {
  const written: string[] = [];
  for (const [file, content] of indexes) {
    const path = join(bundleDir, file);
    const have = readIfExists(path);
    if (have === content || (file === "index.md" && rootHeader(have) === null)) continue;
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content);
    written.push(file);
  }
  return written;
}

/** log.md: `- YYYY-MM-DD <text>` lines, newest first, under at most one `# ` heading. */
function checkLog(bundleDir: string, errors: Finding[]) {
  const content = readIfExists(join(bundleDir, "log.md"));
  if (content === null) return;
  let headings = 0;
  let above: string | null = null;
  content.split(/\r?\n/).forEach((line, i) => {
    const f = (message: string) => errors.push({ code: "E8", file: "log.md", message: `line ${i + 1} ${message}` });
    if (line.trim() === "" || (line.startsWith("# ") && ++headings === 1)) return;
    const date = isoDate(/^- (\d{4}-\d{2}-\d{2}) \S/.exec(line)?.[1]);
    if (date === null) return f("is not `- YYYY-MM-DD <text>` with a real date");
    if (above !== null && date > above) f("is dated later than the entry above it: newest first");
    above = date;
  });
}

/** A generated file apart from when it was generated. */
const stripAt = (s: string) => s.replace(/^(generated: \{.*\bat: )[^,}\s]+/m, "$1<at>");

/** With a binary, `interfaces/cli.md` must be what `gen-cli.ts` would write for it now. */
async function checkCli(bundleDir: string, opts: LintOptions, now: Date, errors: Finding[], warnings: Finding[]) {
  const file = "interfaces/cli.md";
  const { binary } = opts;
  if (binary === undefined) {
    // The exemption from dates is never silent.
    if (existsSync(join(bundleDir, file))) warnings.push({ code: "W8", file, message: "not compared with the binary; run with --with-binary <path>" });
    return;
  }
  const f = (message: string) => errors.push({ code: "E10", file, message });
  const todo = "run `bun knowledge/gen-cli.ts <binary>`";
  let fresh: string;
  try {
    fresh = await generateCli(binary, now, opts.binaryTimeoutMs);
  } catch (e) {
    return f(`cannot regenerate the CLI reference: ${(e as Error).message}`);
  }
  const have = readIfExists(join(bundleDir, file));
  if (have === null) f(`missing; ${todo}`);
  else if (stripAt(have) !== stripAt(fresh)) f(`differs from the binary's --help; ${todo}`);
}

export async function lint(bundleDir: string, repoRoot: string, opts: LintOptions = {}): Promise<LintResult> {
  const errors: Finding[] = [];
  const warnings: Finding[] = [];
  const concepts: Concept[] = [];
  // Directories holding a concept that cannot be listed: their index would silently drop it.
  const unlisted = new Set<string>();
  const now = opts.now ?? new Date();
  for (const file of conceptFiles(bundleDir)) {
    const { concept, error } = readConcept(bundleDir, file);
    if (!KEBAB_FILE.test(posix.basename(file))) errors.push({ code: "E2", file, message: "file names are kebab-case" });
    if (error) errors.push(error);
    if (!concept || !listable(concept)) unlisted.add(file.split("/")[0]);
    if (concept) {
      concepts.push(concept);
      checkStructure(concept, now, errors);
    }
  }
  checkFiles(bundleDir, errors);
  const gitTracked = opts.gitTracked ?? (opts.gitDate ? async () => true : (p: string) => gitIsTracked(repoRoot, p));
  for (const c of concepts) await checkPaths(c, repoRoot, bundleDir, gitTracked, errors);
  const gitDate = opts.gitDate ?? ((p: string) => gitLastCommit(repoRoot, p));
  const gitDirty = opts.gitDirty ?? ((p: string) => gitHasChanges(repoRoot, p));
  const gitFirst = opts.gitFirst ?? opts.gitDate ?? ((p: string) => gitFirstCommit(repoRoot, p));
  // Without history nothing can be stale, which must not read as fresh. A doubled `gitDate` needs no repository.
  if (!opts.gitDate && git(repoRoot, ["rev-parse", "--verify", "-q", "HEAD"]) === null) {
    warnings.push({ code: "W7", file: ".", message: "no git history: staleness was not checked" });
  } else if (!opts.gitDate && git(repoRoot, ["rev-parse", "--is-shallow-repository"])?.trim() === "true") {
    // The oldest commit a shallow clone has seems to add every path, so its date would make false E9s.
    warnings.push({ code: "W7", file: ".", message: "shallow clone: staleness was not checked; fetch full history" });
  } else {
    for (const c of concepts) await checkStale(c, repoRoot, now, gitDate, gitDirty, errors);
  }
  const bundleRel = posix.relative(repoRoot, bundleDir);
  await checkWarnings(concepts, now, (c) => gitFirst(posix.join(bundleRel, c.file)), warnings);
  const indexes = generateIndexes(bundleDir, concepts);
  // Neither compared nor written: the concept's own error keeps the lint red.
  for (const dir of unlisted) indexes.delete(`${dir}/index.md`);
  checkIndexes(bundleDir, indexes, errors);
  checkLog(bundleDir, errors);
  await checkCli(bundleDir, opts, now, errors, warnings);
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

/** The command line over one bundle. `--check` never writes; `--fix` writes, then reports the result. */
export async function main(argv: string[], bundleDir: string, repoRoot: string): Promise<{ code: number; lines: string[] }> {
  let args: ReturnType<typeof parseArgs>;
  try {
    args = parseArgs(argv);
  } catch (e) {
    const usage = "usage: bun knowledge/lint.ts [--fix] [--check] [--with-binary <path>]";
    return { code: 2, lines: [`${(e as Error).message}; ${usage}`] };
  }
  const lines: string[] = [];
  let r = await lint(bundleDir, repoRoot, { binary: args.binary });
  if (args.fix && !args.check) {
    const written = writeIndexes(bundleDir, r.indexes);
    lines.push(...written.map((file) => `wrote ${file}`));
    if (written.length) r = await lint(bundleDir, repoRoot, { binary: args.binary });
  }
  for (const w of r.warnings) lines.push(`warning ${w.code} ${w.file}: ${w.message}`);
  for (const e of r.errors) lines.push(`error ${e.code} ${e.file}: ${e.message}`);
  lines.push(`${r.concepts.length} concepts, ${r.errors.length} errors, ${r.warnings.length} warnings`);
  return { code: r.errors.length ? 1 : 0, lines };
}

if (import.meta.main) {
  const bundleDir = import.meta.dir;
  const { code, lines } = await main(process.argv.slice(2), bundleDir, resolve(bundleDir, ".."));
  for (const line of lines) (code === 2 ? console.error : console.log)(line);
  process.exit(code);
}
