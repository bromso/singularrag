import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { cpSync, mkdtempSync, rmSync, writeFileSync, readFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { lint, isoDate, splitFrontmatter, readConcept, TYPES, DIRS } from "./lint";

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
const pairs = (r: { errors: { code: string; file: string }[] }) => r.errors.map((e) => [e.code, e.file]).sort();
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
    expect(pairs(r)).toEqual([["E2", "schemas/run-shape.md"], ["E2", "stray.md"], ["E2", "terms/run.md"]]);
    expect(r.errors.find((e) => e.file === "stray.md")!.message).toBe("concept outside the six directories (at the bundle root)");
  });

  test("a long or multi-line description is E3", async () => {
    edit("terms/run.md", (s) => s.replace("description: One execution of the engine", `description: ${"x".repeat(161)}`));
    edit("runbooks/run-it.md", (s) => s.replace("description: How to run the fixture", "description: |\n  two\n  lines"));
    expect(pairs(await run())).toEqual([["E3", "runbooks/run-it.md"], ["E3", "terms/run.md"]]);
  });

  test("a stable concept without verified, or a malformed verified entry, is E4", async () => {
    edit("components/engine.md", (s) => s.replace(/verified:\n  - \{ by: human:jonas, at: 2026-10-30 \}\n/, ""));
    edit("terms/run.md", (s) => s.replace("status: draft", "status: stable\nverified:\n  - { by: human:jonas }"));
    expect(pairs(await run())).toEqual([["E4", "components/engine.md"], ["E4", "terms/run.md"]]);
  });

  test("a date is read from a string or a Date, as an ISO string", () => {
    expect(isoDate("2026-10-30")).toBe("2026-10-30");
    expect(isoDate(new Date("2026-10-30T00:00:00Z"))).toBe("2026-10-30T00:00:00.000Z");
    expect(isoDate(new Date("nonsense"))).toBeNull();
    expect(isoDate("yesterday")).toBeNull();
    expect(isoDate(undefined)).toBeNull();
  });

  test("a generated stable concept needs no verified", async () => {
    edit("terms/run.md", (s) => s.replace("status: draft", "status: stable\ngenerated: { by: process:test, at: 2026-10-30T00:00:00Z }"));
    expect((await run()).errors).toEqual([]);
  });

  test("a missing required heading is E7 and an H1 in the body is E7", async () => {
    edit("components/engine.md", (s) => s.replace("## Invariants\n\nIt returns.\n\n", ""));
    edit("terms/run.md", (s) => s.replace("The definition", "# Run\n\nThe definition"));
    const r = await run();
    expect(pairs(r)).toEqual([["E7", "components/engine.md"], ["E7", "terms/run.md"]]);
    expect(r.errors.find((e) => e.file === "components/engine.md")!.message).toContain("## Invariants");
  });

  test("fixtures_are_not_concepts", async () => {
    mkdirSync(join(bundle, "__fixtures__", "x"), { recursive: true });
    writeFileSync(join(bundle, "__fixtures__", "x", "bad.md"), "no frontmatter");
    expect((await run()).errors).toEqual([]);
  });
});

describe("resource", () => {
  test("a missing or empty resource is one E5", async () => {
    edit("components/engine.md", (s) => s.replace("resource: src/engine.rs\n", ""));
    edit("schemas/run-shape.md", (s) => s.replace("resource: src/engine.rs", 'resource: ""'));
    edit("terms/run.md", (s) => s.replace("status: draft", "status: draft\nresource: 7"));
    expect(pairs(await run())).toEqual([["E5", "components/engine.md"], ["E5", "schemas/run-shape.md"], ["E5", "terms/run.md"]]);
  });
});

describe("fenced code", () => {
  test("a comment inside a fence is not an H1", async () => {
    edit("runbooks/run-it.md", (s) => s.replace("Call `run()`.", "```bash\n# build first\ncargo build\n```"));
    expect((await run()).errors).toEqual([]);
  });

  test("a heading inside a fence does not satisfy a required heading", async () => {
    edit("runbooks/run-it.md", (s) => s.replace("## Steps\n\nCall `run()`.", "~~~~md\n```\n## Steps\n~~~~"));
    const r = await run();
    expect(pairs(r)).toEqual([["E7", "runbooks/run-it.md"]]);
    expect(r.errors[0].message).toContain("## Steps");
  });

  test("a link inside a fence is not collected, and the body is kept whole", () => {
    edit("terms/run.md", (s) => s + "\n   ```text info\n[gone](gone.md)\n   ```\n");
    const { concept } = readConcept(bundle, "terms/run.md");
    expect(concept!.links).toEqual(["../components/engine.md"]);
    expect(concept!.body).toContain("[gone](gone.md)");
  });
});

describe("values", () => {
  test("an impossible date is not a date", async () => {
    expect(isoDate("2026-13-45")).toBeNull();
    expect(isoDate("2026-02-31")).toBeNull();
    expect(isoDate("2026-02-28T25:00:00Z")).toBeNull();
    expect(isoDate("2028-02-29")).toBe("2028-02-29");
    edit("components/engine.md", (s) => s.replace("at: 2026-10-30", "at: 2026-13-45"));
    edit("terms/run.md", (s) => s.replace("status: draft", "status: stable\nverified:\n  - { by: human:jonas, at: 2026-02-31 }"));
    expect(pairs(await run())).toEqual([["E4", "components/engine.md"], ["E4", "terms/run.md"]]);
  });

  test("CRLF line endings are read as LF", async () => {
    edit("terms/run.md", (s) => s.replaceAll("\n", "\r\n"));
    expect((await run()).errors).toEqual([]);
  });

  test("empty frontmatter is not a mapping, and a closing fence may end the file", async () => {
    expect(splitFrontmatter("---\n---\n").error).toBe("frontmatter is not a mapping");
    expect(splitFrontmatter("---\ntype: Term\n---")).toEqual({ fm: { type: "Term" }, body: "" });
    edit("terms/run.md", () => "---\n---\n");
    expect(pairs(await run())).toEqual([["E1", "terms/run.md"]]);
  });

  test("a one-line block scalar description passes", async () => {
    edit("terms/run.md", (s) => s.replace("description: One execution of the engine", "description: >\n  One execution of the engine"));
    edit("runbooks/run-it.md", (s) => s.replace("description: How to run the fixture", "description: |\n  How to run the fixture"));
    const r = await run();
    expect(r.errors).toEqual([]);
    expect(r.concepts.find((c) => c.file === "terms/run.md")!.fm.description).toBe("One execution of the engine");
  });

  test("a description of 160 characters passes and 161 fails", async () => {
    edit("terms/run.md", (s) => s.replace("description: One execution of the engine", `description: ${"x".repeat(160)}`));
    edit("runbooks/run-it.md", (s) => s.replace("description: How to run the fixture", `description: ${"x".repeat(161)}`));
    const r = await run();
    expect(pairs(r)).toEqual([["E3", "runbooks/run-it.md"]]);
    expect(r.errors[0].message).toContain("at most 160 characters");
  });

  test("a non-string or empty required value is one E1", async () => {
    edit("terms/run.md", (s) => s.replace("type: Term", "type: [Term]"));
    edit("runbooks/run-it.md", (s) => s.replace("status: draft", "status: 3"));
    edit("components/engine.md", (s) => s.replace("title: Engine", 'title: ""'));
    edit("schemas/run-shape.md", (s) => s.replace("description: The shape of a run", "description: { a: b }"));
    edit("interfaces/engine-run.md", (s) => s.replace("status: draft", 'status: ""'));
    const r = await run();
    expect(pairs(r)).toEqual([
      ["E1", "components/engine.md"], ["E1", "interfaces/engine-run.md"], ["E1", "runbooks/run-it.md"],
      ["E1", "schemas/run-shape.md"], ["E1", "terms/run.md"],
    ]);
    for (const e of r.errors) expect(e.message).not.toContain("``");
  });

  test("verified must be a list", async () => {
    edit("components/engine.md", (s) => s.replace("  - { by", "  { by"));
    edit("terms/run.md", (s) => s.replace("status: draft", "status: draft\nverified: { by: human:jonas, at: 2026-10-30 }"));
    expect(pairs(await run())).toEqual([["E4", "components/engine.md"], ["E4", "terms/run.md"]]);
  });

  test("only a well-formed generated exempts from verified", async () => {
    edit("terms/run.md", (s) => s.replace("status: draft", "status: stable\ngenerated: true"));
    edit("runbooks/run-it.md", (s) => s.replace("status: draft", "status: stable\ngenerated: { by: process:test, at: soon }"));
    expect(pairs(await run())).toEqual([["E4", "runbooks/run-it.md"], ["E4", "terms/run.md"]]);
  });
});

describe("command line", () => {
  const cli = (...args: string[]) => Bun.spawnSync([process.execPath, join(import.meta.dir, "lint.ts"), ...args]);

  test("a bad argument prints one usage line and exits 2", () => {
    for (const args of [["--with-binary"], ["--with-binary", "--check"], ["--nope"]]) {
      const p = cli(...args);
      expect(p.exitCode).toBe(2);
      const err = p.stderr.toString().trimEnd();
      expect(err.split("\n")).toHaveLength(1);
      expect(err).toContain("usage:");
    }
  });
});
