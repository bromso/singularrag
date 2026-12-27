import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { cpSync, mkdtempSync, rmSync, writeFileSync, readFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { lint, isoDate, TYPES, DIRS } from "./lint";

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
    expect(codes(r)).toEqual(["E7", "E7"]);
    expect(r.errors.find((e) => e.file === "components/engine.md")!.message).toContain("## Invariants");
  });

  test("fixtures_are_not_concepts", async () => {
    mkdirSync(join(bundle, "__fixtures__", "x"), { recursive: true });
    writeFileSync(join(bundle, "__fixtures__", "x", "bad.md"), "no frontmatter");
    expect((await run()).errors).toEqual([]);
  });
});
