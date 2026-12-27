import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { chmodSync, cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { generateCli, main, parseCommands } from "./gen-cli";
import { lint, main as lintMain } from "./lint";

const FAKE = join(import.meta.dir, "__fixtures__", "fake-singularrag");
const AT = new Date("2026-10-30T12:00:00.500Z");
const FILE = "interfaces/cli.md";

let root: string;
let bundle: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "okf-"));
  cpSync(join(import.meta.dir, "__fixtures__", "conformant"), root, { recursive: true });
  bundle = join(root, "knowledge");
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

/** An executable script standing in for the binary. */
function script(body: string, mode = 0o755): string {
  const path = join(root, "bin");
  writeFileSync(path, `#!/bin/sh\n${body}\n`);
  chmodSync(path, mode);
  return path;
}
/** The E10 findings of a lint against `binary`; the rest of the temp bundle is not asserted on. */
const e10 = async (binary: string) =>
  (await lint(bundle, root, { gitDate: async () => null, binary })).errors.filter((e) => e.code === "E10");
const write = (content: string) => writeFileSync(join(bundle, FILE), content);

describe("parseCommands", () => {
  test("parses the Commands block and skips help", () => {
    const help = "Usage: x\n\nCommands:\n  index     Build\n  doctor    Check\n  help      Print this\n\nOptions:\n";
    expect(parseCommands(help)).toEqual([{ name: "index", summary: "Build" }, { name: "doctor", summary: "Check" }]);
  });
  test("a wrapped summary is not a command, and a command may have no summary", () => {
    const help = "Commands:\n  index  Build the\n         index now\n  bare\n  help   Print this message or\n         the help\n";
    expect(parseCommands(help)).toEqual([{ name: "index", summary: "Build the index now" }, { name: "bare", summary: "" }]);
  });
});

describe("generateCli", () => {
  test("generates a conformant Interface with one section per command", async () => {
    const md = await generateCli(FAKE, AT);
    expect(md.startsWith("---\ntype: Interface\ntitle: CLI\n")).toBe(true);
    expect(md).toContain("generated: { by: process:okf-gen-cli, at: 2026-10-30T12:00:00Z }");
    expect(md).toContain("status: stable");
    expect(md).toContain("### `singularrag index`");
    expect(md).toContain("### `singularrag doctor`");
    expect(md).not.toContain("### `singularrag help`");
    for (const h of ["## Contract", "## Example", "## Related"]) expect(md).toContain(`\n${h}\n`);
    expect(md).not.toMatch(/^# /m);
  });

  test("the binary runs with a fixed terminal environment", async () => {
    expect(await generateCli(FAKE, AT)).toContain("env: COLUMNS=100 NO_COLOR=1 TERM=dumb");
  });

  test("a relative path is resolved against the working directory", async () => {
    expect(await generateCli(relative(process.cwd(), FAKE), AT)).toBe(await generateCli(FAKE, AT));
  });

  test("line endings and trailing whitespace are normalised, and a fence outlasts the backticks in the help", async () => {
    const bin = script(
      `if [ "$1" = --help ]; then printf 'Commands:\\r\\n  x  Run x   \\r\\n'; else printf 'see   \\r\\n\`\`\`\\r\\n# not a heading\\t\\r\\n'; fi`,
    );
    const md = await generateCli(bin, AT);
    expect(md).not.toContain("\r");
    expect(md).not.toMatch(/[ \t]$/m);
    expect(md).toContain("````\nsee\n```\n# not a heading\n````");
  });

  test("the binary's file name does not reach the text", async () => {
    const usage = `echo "Usage: $(basename "$0") [OPTIONS]"`;
    const body = `echo 'Commands:'; echo '  x  X'; ${usage}`;
    const first = await generateCli(script(body), AT);
    expect(first).toContain("Usage: singularrag [OPTIONS]");
    const other = join(root, "another-name");
    cpSync(join(root, "bin"), other);
    expect(await generateCli(other, AT)).toBe(first);
  });

  test("every run of the binary is named singularrag and has ten seconds", async () => {
    const spawn = spyOn(Bun, "spawnSync");
    try {
      await generateCli(FAKE, AT);
      expect(spawn.mock.calls.length).toBe(3);
      for (const [, options] of spawn.mock.calls as any[]) expect(options).toMatchObject({ argv0: "singularrag", timeout: 10_000 });
    } finally {
      spawn.mockRestore();
    }
  });

  test("a binary that hangs is a one-line error and E10", async () => {
    const bin = script("exec sleep 30");
    const started = Date.now();
    const error = await generateCli(bin, AT, 200).then(() => null, (e: Error) => e.message);
    expect(error).toBe(`${bin} --help timed out after 0.2 s`);
    const r = await lint(bundle, root, { gitDate: async () => null, binary: bin, binaryTimeoutMs: 200 });
    expect(r.errors.find((e) => e.code === "E10")!.message).toContain("timed out");
    expect(Date.now() - started).toBeLessThan(5000);
  });

  test("a summary is plain text outside its fence: no tags, links or emphasis", async () => {
    const summary = "Read <PATH> from a [link](x.md), *all* of repo_map and `init`";
    const bin = script(`[ "$1" = --help ] && printf 'Commands:\\n  x  %s\\n' '${summary}' || echo fine`);
    const md = await generateCli(bin, AT);
    expect(md).toContain("\nRead \\<PATH\\> from a \\[link\\]\\(x.md), \\*all\\* of repo\\_map and \\`init\\`\n");
    write(md);
    const r = await lint(bundle, root, { gitDate: async () => null });
    expect(r.errors.filter((e) => e.message.includes("`x.md`"))).toEqual([]);
  });

  test.each([
    ["a missing binary", () => "/nonexistent/singularrag", "not found"],
    ["a non-executable file", () => script("exit 0", 0o644), "cannot run"],
    ["a non-zero exit", () => script("echo boom >&2; echo more >&2; exit 3"), "exited 3: boom more"],
    ["a failing subcommand", () => script(`[ "$1" = --help ] && printf 'Commands:\\n  x  X\\n' && exit 0; exit 4`), "x --help exited 4"],
    ["help without a Commands block", () => script("echo 'Usage: x'"), "no `Commands:` block"],
  ])("%s is an error, in one line, and E10 in the lint", async (_, make, reason) => {
    const bin = make();
    const error = await generateCli(bin, AT).then(() => null, (e: Error) => e.message);
    expect(error).toContain(reason);
    expect(error).toContain(bin);
    expect(error).not.toContain("\n");
    const found = await e10(bin);
    expect(found.map((e) => e.file)).toEqual([FILE]);
    expect(found[0].message).toContain(reason);
  });
});

describe("--with-binary", () => {
  test("a_missing_binary_is_an_error_not_a_skip", async () => {
    expect((await e10("/nonexistent/singularrag")).map((e) => e.file)).toEqual([FILE]);
  });

  test("flags a missing or hand-edited cli.md and accepts a fresh one, whatever its date", async () => {
    expect((await e10(FAKE))[0].message).toContain("missing");
    const fresh = await generateCli(FAKE, AT);
    write(fresh);
    expect(await e10(FAKE)).toEqual([]);
    write(fresh.replaceAll("\n", "\r\n"));
    expect(await e10(FAKE)).toEqual([]);
    for (const edited of [
      fresh.replace("Build or refresh", "Hand edited"),
      fresh.replace("by: process:okf-gen-cli", "by: human:someone"),
      fresh.replace(" }\nresource", ", extra: 1 }\nresource"),
      `${fresh}\n`,
    ]) {
      write(edited);
      expect((await e10(FAKE))[0].message).toContain("differs");
    }
  });

  test("the command line passes the path through", async () => {
    const r = await lintMain(["--with-binary", FAKE], bundle, root);
    expect(r.code).toBe(1);
    expect(r.lines.some((l) => l.startsWith(`error E10 ${FILE}: missing`))).toBe(true);
  });
});

describe("gen-cli command line", () => {
  test("writes cli.md into the bundle", async () => {
    expect(await main([FAKE], bundle)).toEqual({ code: 0, line: `wrote ${join(bundle, FILE)}` });
    expect(await e10(FAKE)).toEqual([]);
  });
  test("a failure is one line, a non-zero exit and no file", async () => {
    const r = await main(["/nonexistent/singularrag"], bundle);
    expect(r.code).toBe(1);
    expect(r.line).toContain("/nonexistent/singularrag");
    expect(r.line).not.toContain("\n");
    expect(existsSync(join(bundle, FILE))).toBe(false);
  });
  test("the script exits non-zero without a path", () => {
    const r = Bun.spawnSync([process.execPath, join(import.meta.dir, "gen-cli.ts")], { stderr: "pipe" });
    expect(r.exitCode).toBe(2);
    expect(r.stderr.toString()).toContain("usage:");
  });
});
