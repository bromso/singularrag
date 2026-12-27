#!/usr/bin/env bun
// Regenerates knowledge/interfaces/cli.md from the binary's --help (design §4, generated content).
// Run: bun knowledge/gen-cli.ts <path-to-singularrag>

import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

/** The commands of clap's `Commands:` block, without `help`. */
export function parseCommands(help: string): { name: string; summary: string }[] {
  const lines = help.split("\n");
  const start = lines.findIndex((l) => l.trim() === "Commands:");
  if (start < 0) return [];
  const out: { name: string; summary: string }[] = [];
  let current: { name: string; summary: string } | null = null;
  for (const l of lines.slice(start + 1)) {
    if (l.trim() === "") break;
    // A command sits two spaces in; anything deeper continues the summary above it.
    const m = /^ {2}(\S+)(.*)$/.exec(l);
    if (m) {
      current = { name: m[1], summary: m[2].trim() };
      if (current.name !== "help") out.push(current);
    } else if (current) current.summary = `${current.summary} ${l.trim()}`.trim();
  }
  return out;
}

/** The same text on every machine: a fixed environment, and none of the caller's variables. */
const helpEnv = () => ({ PATH: process.env.PATH ?? "", COLUMNS: "100", NO_COLOR: "1", TERM: "dumb" });

const NAME = "singularrag";
const TIMEOUT_MS = 10_000;

/** The output of `binary <args>`, with LF line endings and no trailing whitespace; throws a one-line error. */
function help(binary: string, args: string[], timeout: number): string {
  const command = [binary, ...args].join(" ");
  const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();
  let r;
  try {
    r = Bun.spawnSync([binary, ...args], { argv0: NAME, env: helpEnv(), timeout, stdout: "pipe", stderr: "pipe" });
  } catch (e) {
    throw new Error(`cannot run ${command}: ${oneLine((e as Error).message)}`);
  }
  if (r.exitedDueToTimeout) throw new Error(`${command} timed out after ${timeout / 1000} s`);
  if (r.exitCode !== 0) throw new Error(`${command} exited ${r.exitCode ?? r.signalCode}: ${oneLine(r.stderr.toString())}`);
  const text = r.stdout.toString().replaceAll("\r\n", "\n").replace(/[ \t]+$/gm, "").trimEnd();
  // `argv0` names a native binary; a script sees its own path whatever `argv0` says.
  return text.replace(/^([ \t]*Usage: )\S+/gm, `$1${NAME}`);
}

/** `text` as Markdown that renders as itself: no tags, emphasis, code spans or links. */
const plain = (text: string) => text.replace(/[\\<>*_[\]`]/g, "\\$&").replaceAll("\\](", "\\]\\(");

/** `text` in a code block whose fence no backtick run inside it can close. */
function fence(text: string): string {
  const longest = Math.max(2, ...(text.match(/`+/g) ?? []).map((run) => run.length));
  const marks = "`".repeat(longest + 1);
  return `${marks}\n${text}\n${marks}`;
}

export async function generateCli(binary: string, at: Date, timeoutMs = TIMEOUT_MS): Promise<string> {
  // Resolved, so a bare name is a file here and never a search of PATH.
  const path = resolve(binary);
  if (!existsSync(path)) throw new Error(`binary not found: ${path}`);
  const top = help(path, ["--help"], timeoutMs);
  const commands = parseCommands(top);
  if (!commands.length) throw new Error(`${path} --help has no \`Commands:\` block`);
  const sections = commands.map((c) => `### \`singularrag ${c.name}\`\n\n${plain(c.summary)}\n\n${fence(help(path, [c.name, "--help"], timeoutMs))}\n`);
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
    fence(top),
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

/** Writes the reference into one bundle. */
export async function main(argv: string[], bundleDir: string): Promise<{ code: number; line: string }> {
  if (argv.length !== 1) return { code: 2, line: "usage: bun knowledge/gen-cli.ts <path-to-singularrag>" };
  const out = join(bundleDir, "interfaces", "cli.md");
  try {
    const content = await generateCli(argv[0], new Date());
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, content);
  } catch (e) {
    return { code: 1, line: (e as Error).message };
  }
  return { code: 0, line: `wrote ${out}` };
}

if (import.meta.main) {
  const { code, line } = await main(process.argv.slice(2), import.meta.dir);
  (code ? console.error : console.log)(line);
  process.exit(code);
}
