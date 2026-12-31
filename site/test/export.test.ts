import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";

const site = path.resolve(import.meta.dir, "..");
const out = path.join(site, "out");

/** Removes build output, so one bundle's files never reach another's export. */
function clean() {
  for (const dir of [".next", ".source", "out"]) rmSync(path.join(site, dir), { recursive: true, force: true });
}

function exportSite() {
  clean();
  const run = Bun.spawnSync(["bunx", "next", "build"], {
    cwd: site,
    env: {
      ...process.env,
      SITE_BUNDLE_DIR: "../knowledge/__fixtures__/conformant/knowledge",
      SITE_BASE_PATH: "/base",
    },
    stdout: "pipe",
    stderr: "pipe",
  });
  if (run.exitCode !== 0) throw new Error(`next build failed:\n${run.stdout}\n${run.stderr}`);
}

/** The exported HTML of a page, by its address without the base path: "docs/terms/run". */
function html(page: string): string {
  return readFileSync(path.join(out, page, "index.html"), "utf8");
}

beforeAll(exportSite, 300_000);
afterAll(clean);

describe("export of the fixture bundle", () => {
  test("every bundle file becomes a page", () => {
    for (const page of [
      "docs",
      "docs/log",
      "docs/components",
      "docs/components/engine",
      "docs/schemas/run-shape",
      "docs/interfaces/engine-run",
      "docs/runbooks/run-it",
      "docs/decisions/engine-in-rust",
      "docs/terms",
      "docs/terms/run",
    ]) {
      expect(existsSync(path.join(out, page, "index.html"))).toBe(true);
    }
  });

  test("a page shows its body", () => {
    expect(html("docs/terms/run")).toContain("one execution of the engine");
  });

  test("no page links to a Markdown file of the bundle", () => {
    for (const page of ["docs", "docs/components", "docs/components/engine", "docs/terms/run"]) {
      const relative = [...html(page).matchAll(/href="([^"]*)"/g)]
        .map((m) => m[1])
        .filter((href) => !/^https?:/.test(href) && /\.md(#.*)?$/.test(href));
      expect(relative).toEqual([]);
    }
  });

  test("bundle links carry the base path and lead to pages", () => {
    const engine = html("docs/components/engine");
    expect(engine).toContain('href="/base/docs/terms/run/"');
    expect(engine).toContain('href="/base/docs/schemas/run-shape/"');
    expect(html("docs")).toContain('href="/base/docs/components/"');
    expect(html("docs/components")).toContain('href="/base/docs/components/engine/"');
  });
});
