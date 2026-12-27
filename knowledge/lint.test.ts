import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { cpSync, existsSync, mkdtempSync, rmSync, writeFileSync, readFileSync, mkdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { lint, isoDate, splitFrontmatter, readConcept, repoPaths, resolveLink, generateIndexes, main, GENERATED_MARK, GENERATED_FILES, TYPES, DIRS, gitLastCommit, gitFirstCommit, gitHasChanges, gitIsTracked } from "./lint";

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
const warned = (r: { warnings: { code: string; file: string }[] }) => r.warnings.map((w) => [w.code, w.file]).sort();
const edit = (rel: string, f: (s: string) => string) => {
  const p = join(bundle, rel);
  writeFileSync(p, f(readFileSync(p, "utf8")));
};

const CLI = "interfaces/cli.md";
/** Adds a stable generated concept at the one path that may hold one, and lists it in its index. */
async function generated(at: string) {
  const source = readFileSync(join(bundle, "interfaces", "engine-run.md"), "utf8");
  const stamp = `status: stable\ngenerated: { by: process:test, at: ${at} }`;
  writeFileSync(join(bundle, CLI), source.replace("status: draft", stamp).replace("title: Engine run", "title: CLI"));
  writeFileSync(join(bundle, "interfaces", "index.md"), (await run()).indexes.get("interfaces/index.md")!);
}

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
    expect(pairs(r)).toEqual([["E1", "runbooks/run-it.md"], ["E1", "terms/run.md"]]);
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
    await generated("2026-10-30T00:00:00Z");
    expect((await run()).errors).toEqual([]);
  });

  test("only the listed files may carry generated, and only they need no verified", async () => {
    expect(GENERATED_FILES).toEqual(["interfaces/cli.md"]);
    const stamp = "generated: { by: process:test, at: 2026-10-30T00:00:00Z }";
    edit("terms/run.md", (s) => s.replace("status: draft", `status: draft\n${stamp}`));
    edit("components/engine.md", (s) => s.replace("status: stable", `status: stable\n${stamp}`));
    edit("runbooks/run-it.md", (s) => s.replace("status: draft", `status: stable\n${stamp}`));
    const r = await run();
    expect(pairs(r)).toEqual([
      ["E4", "components/engine.md"], ["E4", "runbooks/run-it.md"], ["E4", "runbooks/run-it.md"], ["E4", "terms/run.md"],
    ]);
    expect(r.errors.map((e) => e.message)).toContain(
      "only interfaces/cli.md may carry `generated`; hand-written concepts are verified by a person",
    );
    expect(r.errors.map((e) => e.message)).toContain("a stable concept needs at least one verified entry");
  });

  test("a generated file linted without the binary is W8, never silently exempt", async () => {
    expect(warned(await run()).filter(([code]) => code === "W8")).toEqual([]);
    await generated("2026-10-30T00:00:00Z");
    const r = await run();
    expect(warned(r).filter(([code]) => code === "W8")).toEqual([["W8", "interfaces/cli.md"]]);
    expect(r.warnings.find((w) => w.code === "W8")!.message).toBe("not compared with the binary; run with --with-binary <path>");
    expect(warned(await run({ binary: "/nonexistent" })).filter(([code]) => code === "W8")).toEqual([]);
  });

  test("a missing required heading is E7 and an H1 in the body is E7", async () => {
    edit("components/engine.md", (s) => s.replace("## Invariants\n\nIt returns.\n\n", ""));
    edit("terms/run.md", (s) => s.replace("The definition", "# Run\n\nThe definition"));
    const r = await run();
    expect(pairs(r)).toEqual([["E7", "components/engine.md"], ["E7", "terms/run.md"]]);
    expect(r.errors.find((e) => e.file === "components/engine.md")!.message).toContain("## Invariants");
  });

  test("a required section with nothing in it is E7", async () => {
    edit("components/engine.md", (s) => s.replace("## Invariants\n\nIt returns.\n", "## Invariants\n\n  \n"));
    edit("terms/run.md", (s) => s.replace(/## Related\n[\s\S]*$/, "## Related\n\n"));
    const r = await run();
    expect(pairs(r)).toEqual([["E7", "components/engine.md"], ["E7", "terms/run.md"]]);
    expect(r.errors.map((e) => e.message).sort()).toEqual(["`## Invariants` section is empty", "`## Related` section is empty"]);
  });

  test("a fence or a subheading is content, and an extra empty heading is not required", async () => {
    edit("components/engine.md", (s) => s.replace("## Invariants\n\nIt returns.\n", "## Invariants\n\n```\nx\n```\n"));
    edit("runbooks/run-it.md", (s) => s.replace("## Steps\n\nCall `run()`.", "## Steps\n\n### First\n\nCall `run()`.") + "\n## Notes\n");
    expect((await run()).errors).toEqual([]);
  });

  test("anything but Markdown in the bundle is E2, except its own tooling at the root", async () => {
    for (const f of ["lint.ts", "lint.test.ts", "gen-cli.ts", "gen-cli.test.ts"]) writeFileSync(join(bundle, f), "");
    for (const d of ["__fixtures__/x", "node_modules/y"]) {
      mkdirSync(join(bundle, d), { recursive: true });
      writeFileSync(join(bundle, d, "z.json"), "{}");
    }
    writeFileSync(join(bundle, ".DS_Store"), "");
    expect((await run()).errors).toEqual([]);
    mkdirSync(join(bundle, ".site"));
    const strays = ["components/diagram.png", "components/engine.mdx", "terms/lint.ts", "meta.json", ".site/config.json"];
    for (const f of strays) writeFileSync(join(bundle, f), "");
    const r = await run();
    expect(pairs(r)).toEqual(strays.map((f) => ["E2", f]).sort());
    for (const e of r.errors) expect(e.message).toBe("only Markdown concepts live in the bundle");
  });

  test("a log.md below the root, or an index.md outside the root and the six directories, is E2", async () => {
    mkdirSync(join(bundle, "terms", "sub"));
    mkdirSync(join(bundle, "guides"));
    const strays = ["terms/log.md", "terms/sub/index.md", "guides/index.md"];
    for (const f of strays) writeFileSync(join(bundle, f), "# Stray\n");
    const r = await run();
    expect(pairs(r)).toEqual(strays.map((f) => ["E2", f]).sort());
    expect(r.errors.find((e) => e.file === "terms/log.md")!.message).toBe("`log.md` belongs at the bundle root only");
    expect(r.errors.find((e) => e.file === "guides/index.md")!.message).toBe("`index.md` belongs at the bundle root and in the six directories only");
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
    expect(pairs(r)).toEqual([["E3", "runbooks/run-it.md"], ["E8", "terms/index.md"]]);
    expect(r.errors.find((e) => e.code === "E3")!.message).toContain("at most 160 characters");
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
    for (const stamp of ["true", "{ by: process:test, at: soon }"]) {
      await generated("2026-10-30T00:00:00Z");
      edit(CLI, (s) => s.replace(/^generated: .*$/m, `generated: ${stamp}`));
      const r = await run();
      expect(pairs(r)).toEqual([["E4", CLI]]);
      expect(r.errors[0].message).toBe("`generated` needs `by` and an ISO date `at`");
    }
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

describe("paths and links", () => {
  const toEngine = "(../components/engine.md)";

  test("a resource or source path that does not exist is E5", async () => {
    edit("components/engine.md", (s) => s.replace("resource: src/engine.rs", "resource: src/missing.rs\nsources:\n  - { resource: docs/nope.md, title: Nope }\n  - { resource: https://example.com/spec, title: Web }\n  - { resource: http://example.com/spec }"));
    const r = await run();
    expect(pairs(r)).toEqual([["E5", "components/engine.md"], ["E5", "components/engine.md"]]);
    const messages = r.errors.map((e) => e.message).join(" ");
    expect(messages).toContain("src/missing.rs");
    expect(messages).toContain("docs/nope.md");
  });

  test("only the path part of a resource or source is checked, and it stays in the repository", async () => {
    edit("components/engine.md", (s) => s.replace("resource: src/engine.rs", "resource: src/engine.rs#1-run\nsources:\n  - { resource: src/engine.rs#2-more }"));
    expect((await run()).errors).toEqual([]);
    expect(repoPaths(readConcept(bundle, "components/engine.md").concept!)).toEqual(["src/engine.rs", "src/engine.rs"]);
    edit("terms/run.md", (s) => s.replace("status: draft", 'status: draft\nresource: "#heading"'));
    edit("runbooks/run-it.md", (s) => s.replace("status: draft", `status: draft\nresource: ../${root.split("/").pop()}/src/engine.rs`));
    expect(pairs(await run())).toEqual([["E5", "runbooks/run-it.md"], ["E5", "terms/run.md"]]);
  });

  test("sources that are not a list of mappings with a string resource are E5", async () => {
    edit("terms/run.md", (s) => s.replace("status: draft", "status: draft\nsources: src/engine.rs"));
    edit("runbooks/run-it.md", (s) => s.replace("status: draft", "status: draft\nsources: [src/engine.rs]"));
    edit("components/engine.md", (s) => s.replace("status: stable", "status: stable\nsources:\n  - { title: No resource }\n  - { resource: 7 }"));
    const r = await run();
    expect(pairs(r)).toEqual([["E5", "components/engine.md"], ["E5", "runbooks/run-it.md"], ["E5", "terms/run.md"]]);
    for (const e of r.errors) expect(e.message).toBe("`sources` must be a list of mappings, each with a string `resource`");
  });

  test("a broken relative link is E6", async () => {
    edit("terms/run.md", (s) => s.replace(toEngine, "(../components/motor.md)"));
    const r = await run();
    expect(pairs(r)).toEqual([["E6", "terms/run.md"]]);
    expect(r.errors[0].message).toContain("components/motor.md");
  });

  test("links with fragments and dot prefixes resolve, absolute links do not", async () => {
    edit("terms/run.md", (s) => s.replace(toEngine, "(./../components/engine.md#interface) and [here](#related)"));
    expect((await run()).errors).toEqual([]);
    edit("terms/run.md", (s) => s.replace("(./../components/engine.md#interface)", "(/knowledge/components/engine.md)"));
    expect(pairs(await run())).toEqual([["E6", "terms/run.md"]]);
    expect(resolveLink("terms/run.md", "#related")).toBe("terms/run.md");
    expect(resolveLink("terms/run.md", "/components/engine.md")).toBeNull();
  });

  test("a link inside an inline code span is not a link", async () => {
    edit("terms/run.md", (s) => s + "\nWrite `[a](gone.md)` or ``a ` [b](gone.md)`` or [`c](x)`](../components/engine.md).\n");
    expect((await run()).errors).toEqual([]);
    expect(readConcept(bundle, "terms/run.md").concept!.links).toEqual(["../components/engine.md", "../components/engine.md"]);
    // an unmatched backtick opens nothing, and a span does not cross a blank line
    edit("terms/run.md", (s) => s + "\nA ` stray.\n\n[gone](gone.md) and ` another.\n");
    expect(pairs(await run())).toEqual([["E6", "terms/run.md"]]);
  });

  test("a link to an existing reserved file resolves", async () => {
    edit("terms/run.md", (s) => s + "\n[root](../index.md) and [log](../log.md)\n");
    expect((await run()).errors).toEqual([]);
    edit("terms/run.md", (s) => s + "\n[none](../nowhere/index.md)\n");
    expect(pairs(await run())).toEqual([["E6", "terms/run.md"]]);
  });

  test("a link to a directory with a trailing slash resolves", async () => {
    edit("terms/run.md", (s) => s + "\n[components](../components/) and [root](../)\n");
    expect((await run()).errors).toEqual([]);
  });

  test("a link to a directory without the trailing slash is E6", async () => {
    edit("terms/run.md", (s) => s + "\n[components](../components)\n");
    expect(pairs(await run())).toEqual([["E6", "terms/run.md"]]);
  });

  test("a link that escapes the bundle is E6, even when the file exists", async () => {
    writeFileSync(join(root, "README.md"), "# Readme\n");
    edit("terms/run.md", (s) => s + "\n[readme](../../README.md)\n");
    const r = await run();
    expect(pairs(r)).toEqual([["E6", "terms/run.md"]]);
    expect(r.errors[0].message).toContain("concepts link only inside the bundle");
    expect(r.errors[0].message).toContain("backticks");
  });
});

describe("warnings", () => {
  const five = ["decisions/engine-in-rust.md", "interfaces/engine-run.md", "runbooks/run-it.md", "schemas/run-shape.md", "terms/run.md"];

  test("a tag used by one concept is W1, however often that concept repeats it", async () => {
    expect(warned(await run())).toEqual([["W1", "components/engine.md"]]);
    edit("components/engine.md", (s) => s.replace("tags: [fixture, engine]", "tags: [fixture, fixture, engine]"));
    expect(warned(await run())).toEqual([["W1", "components/engine.md"]]);
  });

  test("an orphan is W2 and an empty Related on a Component is W5", async () => {
    edit("components/engine.md", (s) => s.replace(/## Related\n[\s\S]*$/, "## Related\n\n`[Run](../terms/run.md)`\n\n## Notes\n\n[itself](engine.md)\n"));
    expect(warned(await run())).toEqual(
      [...five.map((f) => ["W2", f]), ["W1", "components/engine.md"], ["W5", "components/engine.md"]].sort(),
    );
  });

  test("a draft older than 90 days by its newest verified is W3", async () => {
    const stamp = (at: string) => `status: draft\nverified:\n  - { by: human:jonas, at: 2025-01-01 }\n  - { by: human:jonas, at: ${at} }`;
    edit("terms/run.md", (s) => s.replace("status: draft", stamp("2026-08-01"))); // 90.5 days
    edit("runbooks/run-it.md", (s) => s.replace("status: draft", stamp("2026-08-02"))); // 89.5 days
    expect(warned(await run())).toEqual([["W1", "components/engine.md"], ["W3", "terms/run.md"]]);
  });

  test("a body over 400 lines is W4", async () => {
    const pad = (rel: string, total: number) =>
      edit(rel, (s) => s + "line\n".repeat(total - splitFrontmatter(s).body.trimEnd().split("\n").length));
    pad("terms/run.md", 401);
    pad("runbooks/run-it.md", 400);
    expect(warned(await run())).toEqual([["W1", "components/engine.md"], ["W4", "terms/run.md"]]);
  });
});

describe("link forms and exact case", () => {
  const toEngine = "(../components/engine.md)";
  const orphanRun = () => edit("components/engine.md", (s) => s.replace("- [Run](../terms/run.md)\n", ""));
  const orphaned = async () => (await run()).warnings.filter((w) => w.code === "W2").map((w) => w.file);

  test("a broken titled link is E6", async () => {
    edit("terms/run.md", (s) => s + `\n[a](gone.md "t") [b](gone.md 't') [c]( gone.md ) [d](gone.md (t))\n`);
    expect(pairs(await run())).toEqual(Array(4).fill(["E6", "terms/run.md"]));
  });

  test("a valid titled link counts as inbound and for W5", async () => {
    edit("components/engine.md", (s) => s.replace(/## Related\n[\s\S]*$/, `## Related\n\n[Run](../terms/run.md "The term (a run)")\n`));
    const r = await run();
    expect(r.errors).toEqual([]);
    expect(warned(r).filter(([code, file]) => code === "W5" || file === "terms/run.md")).toEqual([]);
  });

  test("brackets in the link text do not hide the link", async () => {
    edit("terms/run.md", (s) => s + "\n[a [b] c](../components/engine.md) [a [b [c]] \\] d](../components/engine.md#interface)\n");
    expect((await run()).errors).toEqual([]);
    expect(readConcept(bundle, "terms/run.md").concept!.links).toHaveLength(3);
    edit("terms/run.md", (s) => s + "\n[a [b] c](missing.md) [![alt](gone.png)](gone.md)\n");
    const r = await run();
    expect(pairs(r)).toEqual(Array(3).fill(["E6", "terms/run.md"]));
    const messages = r.errors.map((e) => e.message).join(" ");
    for (const target of ["missing.md", "gone.png", "gone.md"]) expect(messages).toContain(`\`${target}\``);
  });

  test("a bracket that opens nothing makes no link", async () => {
    edit("terms/run.md", (s) => s + "\nA range [0, 1) and\n\nf](gone.md) and \\[g](gone.md).\n");
    expect((await run()).errors).toEqual([]);
  });

  test("angle brackets are unwrapped and percent encoding is decoded", async () => {
    edit("terms/run.md", (s) => s.replace(toEngine, `(<../components/engine.md> "t") and [e](../components/%65ngine.md)`));
    expect((await run()).errors).toEqual([]);
    edit("terms/run.md", (s) => s + "\n[a](<gone file.md>) [b](%2e%2e/%2e%2e/README.md) [c](100%.md)\n");
    const r = await run();
    expect(pairs(r)).toEqual(Array(3).fill(["E6", "terms/run.md"]));
    expect(r.errors.map((e) => e.message).join(" ")).toContain("leaves the bundle");
  });

  test("a link in the wrong case is E6", async () => {
    for (const target of ["../components/Engine.md", "../Components/engine.md", "../Components/"]) {
      edit("terms/run.md", (s) => s + `\n[x](${target})\n`);
    }
    expect(pairs(await run())).toEqual(Array(3).fill(["E6", "terms/run.md"]));
  });

  test("a resource or source in the wrong case is E5", async () => {
    edit("components/engine.md", (s) => s.replace("resource: src/engine.rs", "resource: src/Engine.rs\nsources:\n  - { resource: Src/engine.rs }"));
    expect(pairs(await run())).toEqual(Array(2).fill(["E5", "components/engine.md"]));
  });

  test("a resource outside the repository is E5", async () => {
    edit("components/engine.md", (s) => s.replace("resource: src/engine.rs", "resource: .."));
    edit("terms/run.md", (s) => s.replace("status: draft", "status: draft\nresource: src/../.."));
    edit("runbooks/run-it.md", (s) => s.replace("status: draft", "status: draft\nresource: /src/engine.rs"));
    expect(pairs(await run())).toEqual([["E5", "components/engine.md"], ["E5", "runbooks/run-it.md"], ["E5", "terms/run.md"]]);
  });

  test("a self-link is not an inbound link", async () => {
    orphanRun();
    edit("terms/run.md", (s) => s + "\n[itself](run.md) and [here](#related)\n");
    expect(await orphaned()).toEqual(["terms/run.md"]);
  });

  test("only a draft gets W3", async () => {
    const old = "verified:\n  - { by: human:jonas, at: 2025-01-01 }";
    edit("terms/run.md", (s) => s.replace("status: draft", `status: stable\n${old}`));
    edit("runbooks/run-it.md", (s) => s.replace("status: draft", `status: deprecated\n${old}`));
    expect((await run()).warnings.filter((w) => w.code === "W3")).toEqual([]);
  });

  test("W5 counts only links to another concept", async () => {
    edit("components/engine.md", (s) => s.replace(/## Related\n[\s\S]*$/, "## Related\n\n[here](#related) [self](engine.md) [index](../index.md) [dir](../terms/) [gone](gone.md)\n"));
    expect((await run()).warnings.filter((w) => w.code === "W5").map((w) => w.file)).toEqual(["components/engine.md"]);
  });

  test("tags that are not strings are one E1 and are not counted", async () => {
    edit("components/engine.md", (s) => s.replace("tags: [fixture, engine]", "tags: [1, true, engine]"));
    edit("terms/run.md", (s) => s.replace("status: draft", "status: draft\ntags: solo"));
    const r = await run();
    expect(pairs(r)).toEqual([["E1", "components/engine.md"], ["E1", "terms/run.md"]]);
    for (const e of r.errors) expect(e.message).toBe("tags must be a list of strings");
    expect(r.warnings.filter((w) => w.code === "W1")).toEqual([]);
  });

  test("a reference-style link or definition is W6", async () => {
    edit("terms/run.md", (s) => s + "\nSee [the engine][e].\n");
    edit("runbooks/run-it.md", (s) => s + "\n[e]: ../components/engine.md \"Engine\"\n");
    edit("schemas/run-shape.md", (s) => s + "\nSee [engine][].\n");
    expect((await run()).warnings.filter((w) => w.code === "W6").map((w) => w.file).sort()).toEqual(
      ["runbooks/run-it.md", "schemas/run-shape.md", "terms/run.md"],
    );
    expect((await run()).warnings.find((w) => w.code === "W6")!.message).toBe("reference-style link is not checked; use an inline link");
  });

  test("code, footnotes and bracketed prose are not reference-style links", async () => {
    edit("terms/run.md", (s) => s + "\n`a[0][1]` and a note[^1].\n\n[^1]: note\n\n[TODO]: write the rest\n\n```\n[x][y]\n[y]: z\n```\n");
    expect((await run()).warnings.filter((w) => w.code === "W6")).toEqual([]);
  });
});

describe("indexes", () => {
  const read = (rel: string) => readFileSync(join(bundle, rel), "utf8");
  const term = (name: string, title: string, description = "A term") =>
    writeFileSync(join(bundle, "terms", `${name}.md`), `---\ntype: Term\ntitle: ${title}\ndescription: ${description}\nstatus: draft\n---\n\nText.\n\n## Related\n`);
  const listing = async (dir: string) => generateIndexes(bundle, (await run()).concepts).get(`${dir}/index.md`)!;

  test("a directory index lists its concepts by title with their descriptions", async () => {
    const r = await run();
    const idx = generateIndexes(bundle, r.concepts);
    expect(idx.get("components/index.md")).toBe("# Components\n\nThe units of the architecture, one responsibility each.\n\n* [Engine](engine.md) - Runs the fixture\n");
    expect([...idx.keys()].sort()).toEqual(["components/index.md", "decisions/index.md", "index.md", "interfaces/index.md", "runbooks/index.md", "schemas/index.md", "terms/index.md"]);
  });

  test("the root index keeps its hand-written header and lists the six directories after the marker", async () => {
    const root = generateIndexes(bundle, (await run()).concepts).get("index.md")!;
    expect(root.startsWith("---\nokf_version: \"0.2\"\n---\n# Fixture bundle\n\nA six-concept bundle used by the lint's tests.\n\n" + GENERATED_MARK + "\n")).toBe(true);
    expect(root).toContain("* [Components](components/) - The units of the architecture, one responsibility each.");
    expect(root).toContain("* [Terms](terms/) - ");
  });

  test("titles sort lower-cased by code point, ties by file path, whatever the locale", async () => {
    // U+FF41 precedes U+1D538 by code point but follows it by UTF-16 unit.
    const titles = { a: "zeta", b: "\u00c9clair", c: "Alpha", d: "eclair", e: "Zulu", f: "beta", h: "tie", g: "Tie", i: "\u{1D538}", j: "\uFF41" };
    for (const [name, title] of Object.entries(titles)) term(name, title);
    const listed = [...(await listing("terms")).matchAll(/^\* \[(.*)\]\((.*)\) - /gm)].map((m) => [m[1], m[2]]);
    expect(listed).toEqual([
      ["Alpha", "c.md"], ["beta", "f.md"], ["eclair", "d.md"], ["Run", "run.md"], ["Tie", "g.md"], ["tie", "h.md"],
      ["zeta", "a.md"], ["Zulu", "e.md"], ["\u00c9clair", "b.md"], ["\uFF41", "j.md"], ["\u{1D538}", "i.md"],
    ]);
  });

  test("awkward titles and descriptions keep the bullet form, and broken ones are left out", async () => {
    term("odd", '"A [b] c\\nd"', '"one - two"');
    term("untitled", '""');
    term("long", "Long", "x".repeat(161));
    edit("terms/run.md", (s) => s.replace("title: Run\n", ""));
    const idx = await listing("terms");
    expect(idx).toBe("# Terms\n\nThe glossary the other concepts use.\n\n* [A \\[b\\] c d](odd.md) - one - two\n");
  });

  test("an index that differs from the generated one is E8, and writing it clears the error", async () => {
    writeFileSync(join(bundle, "components", "index.md"), "# Components\n\n* stale\n");
    const r = await run();
    expect(pairs(r)).toEqual([["E8", "components/index.md"]]);
    for (const [p, content] of r.indexes) writeFileSync(join(bundle, p), content);
    expect((await run()).errors).toEqual([]);
  });

  test("a missing directory index is E8 too", async () => {
    rmSync(join(bundle, "terms", "index.md"));
    expect(pairs(await run())).toEqual([["E8", "terms/index.md"]]);
  });

  test("a missing root index, or one without the marker, is E8 and --fix leaves it to the author", async () => {
    const without = read("index.md").replace(GENERATED_MARK + "\n", "");
    writeFileSync(join(bundle, "index.md"), without);
    let r = await run();
    expect(pairs(r)).toEqual([["E8", "index.md"]]);
    expect(r.errors[0].message).toContain(GENERATED_MARK);
    expect((await main(["--fix"], bundle, root)).code).toBe(1);
    expect(read("index.md")).toBe(without);

    rmSync(join(bundle, "index.md"));
    r = await run();
    expect(pairs(r)).toEqual([["E8", "index.md"]]);
    expect(r.errors[0].message).toContain("create it");
    expect((await main(["--fix"], bundle, root)).code).toBe(1);
    expect(existsSync(join(bundle, "index.md"))).toBe(false);
  });

  test("--fix keeps the root header's text and writes LF throughout", async () => {
    // A mention of the marker inside a line is header prose, not the marker line.
    const header = `---\r\nokf_version: "0.2"\r\n---\r\n# Mine  \r\n\r\nThe listing follows \`${GENERATED_MARK}\`.\n\n\n${GENERATED_MARK}`;
    writeFileSync(join(bundle, "index.md"), header + "\n\nold listing\n");
    expect((await main(["--fix"], bundle, root)).code).toBe(0);
    expect(read("index.md").startsWith(header.replaceAll("\r\n", "\n") + "\n\n# Directories\n\n* [Components](components/)")).toBe(true);
    expect(read("index.md")).not.toContain("\r");
    expect(read("index.md")).not.toContain("old listing");
  });

  test("fix_is_idempotent", async () => {
    writeFileSync(join(bundle, "components", "index.md"), "# Components\n\n* stale\n");
    rmSync(join(bundle, "terms"), { recursive: true });
    rmSync(join(bundle, "runbooks", "index.md"));
    edit("components/engine.md", (s) => s.replace("- [Run](../terms/run.md)\n", "- [Shape](../schemas/run-shape.md)\n"));

    const check = await main(["--check"], bundle, root);
    expect(check.code).toBe(1);
    expect(check.lines.filter((l) => l.startsWith("wrote "))).toEqual([]);
    expect(read("components/index.md")).toBe("# Components\n\n* stale\n");
    expect(existsSync(join(bundle, "runbooks", "index.md"))).toBe(false);
    expect((await main(["--fix", "--check"], bundle, root)).code).toBe(1);
    expect(existsSync(join(bundle, "runbooks", "index.md"))).toBe(false);

    const fix = await main(["--fix"], bundle, root);
    expect(fix.code).toBe(0);
    expect(fix.lines.filter((l) => l.startsWith("wrote ")).sort()).toEqual(
      ["wrote components/index.md", "wrote runbooks/index.md", "wrote terms/index.md"],
    );
    expect(fix.lines.filter((l) => l.startsWith("error "))).toEqual([]);

    const again = await main(["--fix"], bundle, root);
    expect(again.code).toBe(0);
    expect(again.lines.filter((l) => l.startsWith("wrote "))).toEqual([]);
    const after = await main(["--check"], bundle, root);
    expect(after.code).toBe(0);
    expect(after.lines.at(-1)).toContain("0 errors");
  });

  test("an unlistable concept neither flags nor rewrites its directory's index", async () => {
    const committed = read("terms/index.md");
    const good = read("terms/run.md");
    const broken = [
      good.replace("description: One execution of the engine", `description: ${"x".repeat(161)}`),
      good.replace("title: Run\n", ""),
      good.replace("title: Run", "title: [unclosed"),
      "no frontmatter\n",
    ];
    for (const source of broken) {
      writeFileSync(join(bundle, "terms", "run.md"), source);
      expect((await run()).errors.map((e) => e.file)).toEqual(["terms/run.md"]);
      const fix = await main(["--fix"], bundle, root);
      expect(fix.code).toBe(1);
      expect(fix.lines.filter((l) => l.startsWith("wrote "))).toEqual([]);
      expect(read("terms/index.md")).toBe(committed);
    }
    // Repaired with a new description, the index is really stale.
    writeFileSync(join(bundle, "terms", "run.md"), good.replace("One execution of the engine", "One run"));
    expect(pairs(await run())).toEqual([["E8", "terms/index.md"]]);
  });

  test("a marker inside a fence is header text, and two markers are E8 that --fix leaves alone", async () => {
    const header = `# Mine\r\n\r\n\`\`\`md\r\n${GENERATED_MARK}\r\n\`\`\`\r\n\r\n${GENERATED_MARK}`;
    writeFileSync(join(bundle, "index.md"), header + "\nold\n");
    expect((await main(["--fix"], bundle, root)).code).toBe(0);
    expect(read("index.md").startsWith(header.replaceAll("\r\n", "\n") + "\n\n# Directories\n")).toBe(true);

    const twice = read("index.md") + GENERATED_MARK + "\n";
    writeFileSync(join(bundle, "index.md"), twice);
    const r = await run();
    expect(pairs(r)).toEqual([["E8", "index.md"]]);
    expect(r.errors[0].message).toBe("the root index has more than one generated marker");
    expect((await main(["--fix"], bundle, root)).code).toBe(1);
    expect(read("index.md")).toBe(twice);
  });

  test("CRLF indexes are not stale", async () => {
    for (const rel of ["index.md", "terms/index.md"]) edit(rel, (s) => s.replaceAll("\n", "\r\n"));
    expect((await run()).errors).toEqual([]);
    expect((await main(["--fix"], bundle, root)).lines.filter((l) => l.startsWith("wrote "))).toEqual([]);
  });

  test("index link targets are percent-encoded and resolve back to the file", async () => {
    term("odd name (1) 100%", "Odd");
    const target = /\[Odd\]\(([^)]*)\)/.exec(await listing("terms"))![1];
    expect(target).toBe("odd%20name%20%281%29%20100%25.md");
    expect(resolveLink("terms/index.md", target)).toBe("terms/odd name (1) 100%.md");
  });

  test("a concept file name that is not kebab-case is E2", async () => {
    const names = ["Upper", "under_score", "double--dash", "-lead", "trail-", "with space"];
    for (const n of names) term(n, n.replace(/\W/g, "x"));
    term("good-2-name", "Good");
    const r = await run();
    const e2 = r.errors.filter((e) => e.code === "E2");
    expect(e2.map((e) => e.file).sort()).toEqual(names.map((n) => `terms/${n}.md`).sort());
    for (const e of e2) expect(e.message).toBe("file names are kebab-case");
  });

  test("a bad argument to main is exit 2", async () => {
    const r = await main(["--nope"], bundle, root);
    expect(r.code).toBe(2);
    expect(r.lines).toHaveLength(1);
    expect(r.lines[0]).toContain("usage:");
  });
});

describe("log", () => {
  const log = (body: string) => writeFileSync(join(bundle, "log.md"), body);
  const messages = async () => {
    const r = await run();
    expect(pairs(r)).toEqual(r.errors.map(() => ["E8", "log.md"]));
    return r.errors.map((e) => e.message);
  };

  test("dated lines newest first, blank lines and one heading pass", async () => {
    log("# Log\n\n- 2026-10-30 b\n- 2026-10-30 c\n\n- 2026-09-01 a\n");
    expect(await messages()).toEqual([]);
  });

  test("an undated line, an impossible date, an empty entry and a second heading are E8", async () => {
    log("# Log\n\nadded something\n- 2026-02-31 x\n- 2026-10-30 \n# Again\n");
    const m = await messages();
    expect(m.map((x) => x.split(" ").slice(0, 2).join(" "))).toEqual(["line 3", "line 4", "line 5", "line 6"]);
  });

  test("a line dated later than the line above it is E8", async () => {
    log("# Log\n\n- 2026-09-01 a\n- 2026-10-30 b\n- 2026-10-01 c\n");
    const m = await messages();
    expect(m).toHaveLength(1);
    expect(m[0]).toStartWith("line 4 ");
    expect(m[0]).toContain("newest first");
  });
});

/**
 * No inherited `GIT_*` and no developer config. Every git call in these tests takes it: under a git hook,
 * `GIT_DIR` would otherwise send the fixture's commits to the real branch.
 */
function hermeticEnv() {
  const inherited = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("GIT_")));
  return { ...inherited, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" };
}

/** A repository over the fixture, independent of the developer's git config; `commit` dates author and committer. */
function gitRepo(dir: string) {
  const env = hermeticEnv();
  const git = (args: string[], date?: string) => {
    const dated = date ? { GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date } : {};
    const fixed = ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false"];
    execFileSync("git", [...fixed, ...args], { cwd: dir, stdio: "pipe", env: { ...env, ...dated } });
  };
  const commit = (date: string) => {
    git(["add", "-A"]);
    git(["commit", "-q", "--allow-empty", "-m", "c"], date);
  };
  git(["init", "-q", "-b", "main"]);
  commit("2026-10-01T10:00:00Z");
  return { git, commit };
}

describe("staleness", () => {
  const ENGINE = "components/engine.md"; // the one stable concept: resource src/engine.rs, verified 2026-10-30
  /** The lint with its real git defaults. */
  const real = (now = "2026-10-30T12:00:00Z") => lint(bundle, root, { now: new Date(now) });
  const change = (text: string, rel = "src/engine.rs") => writeFileSync(join(root, rel), `// ${text}\n`);
  const verify = (at: string) => edit(ENGINE, (s) => s.replace("at: 2026-10-30 }", `at: ${at} }`));

  test("a stable concept whose resource changed after its verification is E9", async () => {
    const g = gitRepo(root);
    change("changed");
    g.commit("2026-11-01T10:00:00Z");
    const r = await real("2026-11-05T12:00:00Z");
    expect(pairs(r)).toEqual([["E9", ENGINE]]);
    expect(r.errors[0].message).toBe(
      "stale: `src/engine.rs` changed in a commit dated 2026-11-01, after the last verification (2026-10-30); add a `verified` entry after re-reading the concept, or set `status: draft`",
    );
    expect(r.warnings.filter((w) => w.code === "W7")).toEqual([]);
  });

  test("a_same_day_commit_is_fresh_and_a_next_day_commit_is_stale", async () => {
    const g = gitRepo(root);
    change("same day");
    g.commit("2026-10-30T23:00:00+02:00");
    expect((await real()).errors).toEqual([]);
    change("next day"); // still 2026-10-30 in UTC, but not where it was committed
    g.commit("2026-10-31T00:30:00+02:00");
    expect(pairs(await real())).toEqual([["E9", ENGINE]]);
  });

  test("a full-instant verification is compared as an instant", async () => {
    const g = gitRepo(root);
    change("committed");
    g.commit("2026-10-30T12:00:00+02:00"); // 10:00Z
    verify("2026-10-30T10:00:00Z");
    expect((await real()).errors).toEqual([]);
    edit(ENGINE, (s) => s.replace("at: 2026-10-30T10:00:00Z", "at: 2026-10-30T09:59:59Z"));
    const r = await real();
    expect(pairs(r)).toEqual([["E9", ENGINE]]);
    expect(r.errors[0].message).toContain("2026-10-30T12:00:00+02:00");
    expect(r.errors[0].message).toContain("2026-10-30T09:59:59Z");
  });

  test("a draft, a deprecated or a re-verified concept is not stale", async () => {
    const g = gitRepo(root);
    change("changed");
    g.commit("2026-11-01T10:00:00Z");
    for (const status of ["draft", "deprecated"]) {
      edit(ENGINE, (s) => s.replace(/status: \w+/, `status: ${status}`));
      expect((await real()).errors).toEqual([]);
    }
    edit(ENGINE, (s) => s.replace(/status: \w+/, "status: stable").replace("at: 2026-10-30 }", "at: 2026-10-30 }\n  - { by: human:jonas, at: 2026-11-02 }"));
    expect((await real("2026-11-05T12:00:00Z")).errors).toEqual([]);
  });

  test("a generated concept is never stale: --with-binary is its truth", async () => {
    const g = gitRepo(root);
    await generated("2026-10-01T00:00:00Z");
    edit(ENGINE, (s) => s.replace(/status: \w+/, "status: draft"));
    change("changed");
    g.commit("2026-11-01T10:00:00Z");
    expect((await real("2026-11-05T12:00:00Z")).errors).toEqual([]);
    change("uncommitted");
    expect((await real("2026-11-05T12:00:00Z")).errors).toEqual([]);
  });

  test("a malformed generated is E4, and exempts from nothing", async () => {
    const g = gitRepo(root);
    await generated("2026-10-30T00:00:00Z");
    edit(CLI, (s) => s.replace(/^generated: .*$/m, "generated: { by: process:test, at: soon }\nverified:\n  - { by: human:jonas, at: 2026-10-30 }"));
    edit(ENGINE, (s) => s.replace(/status: \w+/, "status: draft"));
    change("changed");
    g.commit("2026-11-01T10:00:00Z");
    const r = await real("2026-11-05T12:00:00Z");
    expect(pairs(r)).toEqual([["E4", CLI], ["E9", CLI]]);
  });

  test("a stamp on another concept does not exempt it from staleness", async () => {
    const g = gitRepo(root);
    change("changed");
    g.commit("2026-11-01T10:00:00Z");
    edit(ENGINE, (s) => s.replace("status: stable", "status: stable\ngenerated: { by: process:test, at: 2026-11-01T11:00:00Z }"));
    expect(pairs(await real("2026-11-05T12:00:00Z"))).toEqual([["E4", ENGINE], ["E9", ENGINE]]);
  });

  test("a source path counts too, once, and an untracked or missing path is E5, not E9", async () => {
    const g = gitRepo(root);
    mkdirSync(join(root, "docs"));
    change("spec", "docs/spec.md");
    g.commit("2026-11-01T10:00:00Z");
    edit(ENGINE, (s) => s.replace("resource: src/engine.rs", "resource: src/engine.rs\nsources:\n  - { resource: docs/spec.md#a }\n  - { resource: docs/spec.md#b }"));
    expect(pairs(await real())).toEqual([["E9", ENGINE]]);
    change("untracked", "docs/uncommitted.md");
    edit(ENGINE, (s) => s.replaceAll("docs/spec.md", "docs/uncommitted.md"));
    expect(codes(await real("2026-11-05T12:00:00Z"))).toEqual(["E5", "E5"]);
    edit(ENGINE, (s) => s.replaceAll("docs/uncommitted.md", "docs/spec.md"));
    rmSync(join(root, "docs", "spec.md"));
    g.commit("2026-11-02T10:00:00Z");
    expect(codes(await real())).toEqual(["E5", "E5"]);
  });

  test("a modified or staged resource counts as changed today", async () => {
    const g = gitRepo(root);
    change("dirty");
    for (const stage of [false, true]) {
      if (stage) g.git(["add", "-A"]);
      const r = await real("2026-11-05T12:00:00Z");
      expect(pairs(r)).toEqual([["E9", ENGINE]]);
      expect(r.errors[0].message).toContain("`src/engine.rs` has uncommitted changes");
      expect(r.errors[0].message).toContain("2026-10-30");
    }
  });

  test("a dirty resource verified today is fresh", async () => {
    gitRepo(root);
    change("dirty");
    verify("2026-11-05");
    const noon = new Date(2026, 10, 5, 12, 0); // local parts: "today" is this machine's day
    expect((await lint(bundle, root, { now: noon })).errors).toEqual([]);
  });

  test("today is the local day, not the UTC one", async () => {
    const zone = process.env.TZ;
    process.env.TZ = "Pacific/Auckland"; // `bun test` defaults to UTC, where the two never differ
    try {
      const early = new Date(2026, 10, 5, 0, 30);
      expect(early.toISOString().slice(0, 10)).toBe("2026-11-04");
      const dirty = () => run({ gitDirty: async () => true, now: early });
      verify("2026-11-05");
      expect((await dirty()).errors).toEqual([]);
      edit(ENGINE, (s) => s.replace("at: 2026-11-05", "at: 2026-11-04"));
      const r = await dirty();
      expect(pairs(r)).toEqual([["E9", ENGINE]]);
      expect(r.errors[0].message).toContain("counted as changed today (2026-11-05)");
    } finally {
      process.env.TZ = zone ?? "Etc/UTC";
    }
  });

  test("inherited GIT_ variables do not redirect the helper or the lint", async () => {
    const before = process.env.GIT_DIR;
    const bogus = join(root, "bogus-git-dir");
    process.env.GIT_DIR = bogus;
    try {
      const g = gitRepo(root);
      change("changed");
      g.commit("2026-11-01T10:00:00Z");
      expect(existsSync(bogus)).toBe(false);
      const r = await real("2026-11-05T12:00:00Z");
      expect(pairs(r)).toEqual([["E9", ENGINE]]);
      expect(r.warnings.filter((w) => w.code === "W7")).toEqual([]);
      expect(await gitFirstCommit(root, "src/engine.rs")).toStartWith("2026-10-01");
      change("dirty");
      expect(await gitHasChanges(root, "src/engine.rs")).toBe(true);
    } finally {
      if (before === undefined) delete process.env.GIT_DIR;
      else process.env.GIT_DIR = before;
    }
  });

  test("the dirty check is injectable", async () => {
    const r = await run({ gitDirty: async (p: string) => p === "src/engine.rs", now: new Date("2026-11-05T12:00:00Z") });
    expect(pairs(r)).toEqual([["E9", ENGINE]]);
  });

  test("a path that exists but is not tracked by git is E5", async () => {
    const g = gitRepo(root);
    mkdirSync(join(root, "notes"));
    change("untracked", "notes/a.md");
    edit(ENGINE, (s) => s.replace("resource: src/engine.rs", "resource: notes/\nsources:\n  - { resource: notes/a.md#x }\n  - { resource: src }\n  - { resource: src/engine.rs }"));
    const r = await real();
    expect(pairs(r)).toEqual([["E5", ENGINE], ["E5", ENGINE]]);
    expect(r.errors.map((e) => e.message)).toEqual([
      "path `notes/` exists but is not tracked by git", "path `notes/a.md` exists but is not tracked by git",
    ]);
    g.git(["add", "notes"]); // staged is enough: the next commit carries it
    expect((await real()).errors.filter((e) => e.code === "E5")).toEqual([]);
  });

  test("the tracked check is injectable", async () => {
    const r = await run({ gitTracked: async (p: string) => p !== "src/engine.rs" });
    expect([...new Set(codes(r))]).toEqual(["E5"]);
    for (const e of r.errors) expect(e.message).toBe("path `src/engine.rs` exists but is not tracked by git");
  });

  test("a shallow clone is one W7 and no E9", async () => {
    const g = gitRepo(root);
    change("changed before the verification");
    g.commit("2026-10-29T10:00:00Z");
    writeFileSync(join(root, "other"), "");
    g.commit("2026-11-02T10:00:00Z"); // the one commit a shallow clone has, so every path is dated by it
    expect((await real()).errors).toEqual([]);
    const shallow = mkdtempSync(join(tmpdir(), "okf-shallow-"));
    try {
      execFileSync("git", ["clone", "-q", "--depth", "1", pathToFileURL(root).href, shallow], { env: hermeticEnv(), stdio: "pipe" });
      expect(await gitLastCommit(shallow, "src/engine.rs")).toStartWith("2026-11-02");
      const r = await lint(join(shallow, "knowledge"), shallow, { now: new Date("2026-11-05T12:00:00Z") });
      expect(r.errors).toEqual([]);
      expect(r.warnings.filter((w) => w.code === "W7")).toEqual([
        { code: "W7", file: ".", message: "shallow clone: staleness was not checked; fetch full history" },
      ]);
    } finally {
      rmSync(shallow, { recursive: true, force: true });
    }
  });

  test("the git helpers answer null or false outside a repository", async () => {
    expect(await gitLastCommit(root, "src/engine.rs")).toBeNull();
    expect(await gitFirstCommit(root, "src/engine.rs")).toBeNull();
    expect(await gitHasChanges(root, "src/engine.rs")).toBe(false);
    expect(await gitIsTracked(root, "src/engine.rs")).toBe(true); // no repository to be missing from
  });

  test("no git history is one W7 on the bundle, unless git is doubled", async () => {
    const w7 = async () => (await real()).warnings.filter((w) => w.code === "W7");
    const expected = [{ code: "W7", file: ".", message: "no git history: staleness was not checked" }];
    expect(await w7()).toEqual(expected);
    expect((await run()).warnings.filter((w) => w.code === "W7")).toEqual([]);
    const before = process.env.GIT_DIR;
    const bogus = join(root, "bogus-git-dir");
    process.env.GIT_DIR = bogus;
    try {
      execFileSync("git", ["init", "-q"], { cwd: root, env: hermeticEnv() });
      expect(existsSync(bogus)).toBe(false);
      expect(await w7()).toEqual(expected); // a repository without a commit
    } finally {
      if (before === undefined) delete process.env.GIT_DIR;
      else process.env.GIT_DIR = before;
    }
  });

  test("a draft without verified ages from its first commit for W3", async () => {
    const g = gitRepo(root);
    edit("terms/run.md", (s) => s + "\nLater.\n");
    g.commit("2027-01-31T10:00:00Z");
    expect(await gitFirstCommit(root, "knowledge/terms/run.md")).toStartWith("2026-10-01");
    expect(await gitLastCommit(root, "knowledge/terms/run.md")).toStartWith("2027-01-31");
    const r = await real("2027-02-01T00:00:00Z");
    expect(r.warnings.filter((w) => w.code === "W3").map((w) => w.file).sort()).toEqual([
      "decisions/engine-in-rust.md", "interfaces/engine-run.md", "runbooks/run-it.md", "schemas/run-shape.md", "terms/run.md",
    ]);
  });
});

describe("future dates", () => {
  const now = new Date("2026-10-30T12:00:00Z");
  const stamped = (at: string) => `status: draft\nverified:\n  - { by: human:jonas, at: ${at} }`;

  test("a verification more than a day ahead of now is E4", async () => {
    edit("terms/run.md", (s) => s.replace("status: draft", stamped("2026-11-01")));
    edit("runbooks/run-it.md", (s) => s.replace("status: draft", stamped("2026-10-31T12:00:01Z")));
    await generated("2026-11-01T00:00:00Z");
    const r = await run({ now });
    expect(pairs(r)).toEqual([["E4", CLI], ["E4", "runbooks/run-it.md"], ["E4", "terms/run.md"]]);
    for (const e of r.errors) expect(e.message).toContain("is in the future");
  });

  test("up to a day ahead passes, for time zones", async () => {
    edit("terms/run.md", (s) => s.replace("status: draft", stamped("2026-10-31")));
    edit("runbooks/run-it.md", (s) => s.replace("status: draft", stamped("2026-10-31T12:00:00Z")));
    await generated("2026-10-31T00:00:00Z");
    expect((await run({ now })).errors).toEqual([]);
  });
});
