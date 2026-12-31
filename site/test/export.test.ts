import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register();
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";

// axe reads the globals when it is imported, so it comes after the registration above.
const axe = (await import("axe-core")).default;

/**
 * Rules that fire on Fumadocs' own markup only because happy-dom applies no CSS: both responsive
 * headers are in the HTML and a stylesheet hides one. Colour contrast needs layout, which happy-dom lacks.
 */
const ALLOWED = ["landmark-no-duplicate-banner", "landmark-unique", "color-contrast"];

/**
 * Findings on elements Fumadocs renders and this site does not control. The on-page contents list
 * (`#nd-toc`) sits beside the main landmark, not inside one, so axe's `region` rule names it.
 */
const FUMADOCS_OWNED: ((rule: string, html: string) => boolean)[] = [
  (rule, html) => rule === "region" && html.startsWith('<div id="nd-toc"'),
];

async function violations(page: string): Promise<string[]> {
  const text = html(page).replace(/<script\b[\s\S]*?<\/script>/g, "");
  document.documentElement.innerHTML = text
    .replace(/^<!DOCTYPE html>/i, "")
    .replace(/^<html[^>]*>/, "")
    .replace(/<\/html>\s*$/, "");
  document.documentElement.setAttribute("lang", "en");
  const result = await axe.run(document, {
    rules: Object.fromEntries(ALLOWED.map((id) => [id, { enabled: false }])),
  });
  return result.violations
    .map((v) => ({ id: v.id, nodes: v.nodes.filter((n) => !FUMADOCS_OWNED.some((own) => own(v.id, n.html))) }))
    .filter((v) => v.nodes.length > 0)
    .map((v) => `${v.id}: ${v.nodes[0].html.slice(0, 100)}`);
}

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

  test("a draft page carries the banner as a labelled note", () => {
    const run = html("docs/terms/run");
    expect(run).toContain("Draft. Not yet verified against the code.");
    expect(run).toMatch(/role="note"[^>]*aria-label="Status"|aria-label="Status"[^>]*role="note"/);
  });

  test("a stable page says who verified it and has no banner", () => {
    const engine = html("docs/components/engine");
    expect(engine).toContain("Verified by jonas on 2026-10-30.");
    expect(engine).not.toContain("Not yet verified against the code.");
  });

  test("a concept page shows its type, title, description, tags and sources", () => {
    const engine = html("docs/components/engine");
    expect(engine).toContain("Component");
    expect(engine).toMatch(/<h1[^>]*>Engine<\/h1>/);
    expect(engine).toContain("Runs the fixture");
    expect(engine).toContain("fixture");
    expect(engine).toContain('href="https://github.com/bromso/singularrag/blob/main/src/engine.rs"');
  });

  test("the sidebar follows the indexes and marks drafts", () => {
    const page = html("docs/components/engine");
    const order = ["Components", "Schemas", "Interfaces", "Runbooks", "Decisions", "Terms", "Log"].map((name) =>
      page.indexOf(`>${name}<`),
    );
    expect(order.every((at) => at !== -1)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    // A folder's pages are in the HTML only while it is open, so the badge is read from a page of its own folder.
    expect(html("docs/terms/run")).toMatch(/Run\s*<span[^>]*>Draft<\/span>/);
  });

  test("the pages have a title element", () => {
    expect(html("docs/components/engine")).toContain("<title>Engine · singularrag</title>");
    expect(html("docs/components")).toContain("<title>Components · singularrag</title>");
  });

  test("axe finds nothing on a concept page, a listing and the overview", async () => {
    expect(await violations("docs/terms/run")).toEqual([]);
    expect(await violations("docs/terms")).toEqual([]);
    expect(await violations("docs")).toEqual([]);
  });
});
