import { describe, expect, test } from "bun:test";
import { remarkBundleLinks, resolveLink } from "./links";

const pages = new Set([
  "index.md",
  "log.md",
  "components/index.md",
  "components/store.md",
  "components/indexer.md",
  "terms/index.md",
  "terms/seed.md",
]);

describe("resolveLink", () => {
  test("a sibling file", () => {
    expect(resolveLink("indexer.md", "components/store.md", pages)).toEqual({
      kind: "page",
      url: "/docs/components/indexer",
    });
  });

  test("a file in another directory", () => {
    expect(resolveLink("../terms/seed.md", "components/store.md", pages)).toEqual({
      kind: "page",
      url: "/docs/terms/seed",
    });
  });

  test("an anchor is kept", () => {
    expect(resolveLink("store.md#invariants", "components/indexer.md", pages)).toEqual({
      kind: "page",
      url: "/docs/components/store#invariants",
    });
  });

  test("a directory, from the root index", () => {
    expect(resolveLink("components/", "index.md", pages)).toEqual({ kind: "page", url: "/docs/components" });
  });

  test("a directory with an anchor, and without its slash", () => {
    expect(resolveLink("../terms/#list", "components/store.md", pages)).toEqual({
      kind: "page",
      url: "/docs/terms#list",
    });
    expect(resolveLink("../terms", "components/store.md", pages)).toEqual({ kind: "page", url: "/docs/terms" });
  });

  test("a leading ./ changes nothing", () => {
    expect(resolveLink("./indexer.md", "components/store.md", pages)).toEqual({
      kind: "page",
      url: "/docs/components/indexer",
    });
  });

  test("the root index and the log", () => {
    expect(resolveLink("../index.md", "components/store.md", pages)).toEqual({ kind: "page", url: "/docs" });
    expect(resolveLink("../log.md", "components/store.md", pages)).toEqual({ kind: "page", url: "/docs/log" });
  });

  test("web, mail, in-page and absolute links are external", () => {
    for (const href of ["https://example.org/a.md", "mailto:a@example.org", "#top", "/docs/x"]) {
      expect(resolveLink(href, "components/store.md", pages)).toEqual({ kind: "external" });
    }
  });

  test("a file that is no page is missing", () => {
    expect(resolveLink("ghost.md", "components/store.md", pages)).toEqual({
      kind: "missing",
      target: "components/ghost.md",
    });
  });

  test("a path that leaves the bundle is missing", () => {
    expect(resolveLink("../../README.md", "components/store.md", pages)).toEqual({
      kind: "missing",
      target: "../README.md",
    });
  });
});

describe("remarkBundleLinks", () => {
  const plugin = remarkBundleLinks({ root: "/repo/knowledge", pages });
  const link = (url: string, line = 7) => ({ type: "link", url, position: { start: { line } }, children: [] });

  test("rewrites inline links and link definitions, at any depth", () => {
    const inline = link("../terms/seed.md");
    const definition = { type: "definition", url: "indexer.md", position: { start: { line: 9 } } };
    const tree = { type: "root", children: [{ type: "paragraph", children: [inline] }, definition] };
    plugin(tree, { path: "/repo/knowledge/components/store.md" });
    expect(inline.url).toBe("/docs/terms/seed");
    expect(definition.url).toBe("/docs/components/indexer");
  });

  test("leaves external links alone", () => {
    const external = link("https://example.org/a.md");
    plugin({ type: "root", children: [external] }, { path: "/repo/knowledge/components/store.md" });
    expect(external.url).toBe("https://example.org/a.md");
  });

  test("fails on a missing page, naming the file, the line and the link", () => {
    const tree = { type: "root", children: [link("ghost.md", 12)] };
    expect(() => plugin(tree, { path: "/repo/knowledge/components/store.md" })).toThrow(
      "components/store.md:12 links to ghost.md, which is no page of the bundle",
    );
  });

  test("does nothing for a file outside the bundle", () => {
    const outside = link("ghost.md");
    plugin({ type: "root", children: [outside] }, { path: "/repo/site/content/get-started.mdx" });
    expect(outside.url).toBe("ghost.md");
  });
});

describe("remarkBundleLinks on the site's own pages", () => {
  const plugin = remarkBundleLinks({ root: "/repo/knowledge", pages, sitePages: new Set(["/docs/get-started"]) });
  const link = (url: string, line = 7) => ({ type: "link", url, position: { start: { line } }, children: [] });
  const page = { path: "/repo/site/content/get-started.mdx" };

  test("accepts /docs links to bundle pages and site pages, and leaves them as written", () => {
    const urls = [
      "/docs",
      "/docs/",
      "/docs/components/store",
      "/docs/components/store#schema",
      "/docs/terms/",
      "/docs/log",
      "/docs/get-started",
      "/",
      "https://example.org/docs/ghost",
    ];
    const links = urls.map((url) => link(url));
    plugin({ type: "root", children: links }, page);
    expect(links.map((l) => l.url)).toEqual(urls);
  });

  test("fails on a /docs link to no page, naming the file, the line and the link", () => {
    const tree = { type: "root", children: [{ type: "list", children: [link("/docs/interfaces/cli", 44)] }] };
    expect(() => plugin(tree, page)).toThrow(
      "site/content/get-started.mdx:44 links to /docs/interfaces/cli, which is no page of the site",
    );
  });
});
