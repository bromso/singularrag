import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { buildNav, loadNav, parseListing } from "./nav";

const fixture = path.resolve(import.meta.dir, "../../knowledge/__fixtures__/conformant/knowledge");
const readFixture = (file: string) => {
  try {
    return readFileSync(path.join(fixture, file), "utf8");
  } catch {
    return undefined;
  }
};

const ROOT = `---
okf_version: "0.2"
---
# Bundle

Prose with a [link](components/a.md) that is not an entry.

<!-- generated -->

# Directories

* [Components](components/) - The units.
* [Terms](terms/) - The glossary.
`;

describe("parseListing", () => {
  test("reads the title and the entries of a directory index", () => {
    const listing = parseListing("# Components\n\nBlurb.\n\n* [Engine](engine.md) - Runs the fixture\n");
    expect(listing).toEqual({
      title: "Components",
      entries: [{ title: "Engine", href: "engine.md", description: "Runs the fixture" }],
      unread: [],
    });
  });

  test("takes only what follows the generated marker in the root index", () => {
    expect(parseListing(ROOT).entries.map((e) => e.href)).toEqual(["components/", "terms/"]);
    expect(parseListing(ROOT).title).toBe("Bundle");
  });

  test("keeps a description that contains a dash or brackets whole", () => {
    const listing = parseListing("# T\n\n* [A](a.md) - Reads [x] - then writes (y)\n");
    expect(listing.entries[0].description).toBe("Reads [x] - then writes (y)");
  });

  test("reads a title whose brackets the index generator escaped", () => {
    const listing = parseListing("# T\n\n* [Map \\[v2\\]](map.md) - The map\n");
    expect(listing.entries).toEqual([{ title: "Map [v2]", href: "map.md", description: "The map" }]);
  });

  test("reports list lines with a link that are not in the generated form", () => {
    const listing = parseListing("# T\n\n* [A](a.md) - fine\n- [B](b.md) - dash\n* [C](c.md)\n*  [D](d.md) - two spaces\n");
    expect(listing.entries.map((e) => e.href)).toEqual(["a.md"]);
    expect(listing.unread).toEqual(["- [B](b.md) - dash", "* [C](c.md)", "*  [D](d.md) - two spaces"]);
  });

  test("ignores list lines before the marker of the root index", () => {
    expect(parseListing(`- [x](x.md)\n${ROOT}`).unread).toEqual([]);
  });

  test("returns no entries for a file without a list", () => {
    expect(parseListing("# Log\n\n- 2026-10-30 created\n").entries).toEqual([]);
  });
});

describe("buildNav", () => {
  const files = [
    "components/engine.md",
    "components/index.md",
    "decisions/engine-in-rust.md",
    "decisions/index.md",
    "index.md",
    "interfaces/engine-run.md",
    "interfaces/index.md",
    "log.md",
    "runbooks/index.md",
    "runbooks/run-it.md",
    "schemas/index.md",
    "schemas/run-shape.md",
    "terms/index.md",
    "terms/run.md",
  ];

  test("orders the directories as the root index lists them", () => {
    expect(buildNav(readFixture, files).map((d) => d.dir)).toEqual([
      "components",
      "schemas",
      "interfaces",
      "runbooks",
      "decisions",
      "terms",
    ]);
  });

  test("lists each directory's pages in the order of its index", () => {
    const components = buildNav(readFixture, files)[0];
    expect(components.title).toBe("Components");
    expect(components.pages).toEqual([{ slug: "engine", title: "Engine", description: "Runs the fixture" }]);
  });

  test("fails on a concept that no index lists", () => {
    expect(() => buildNav(readFixture, [...files, "components/ghost.md"])).toThrow(
      "components/ghost.md is not listed in components/index.md",
    );
  });

  test("fails on a listed file that does not exist", () => {
    const withoutEngine = files.filter((f) => f !== "components/engine.md");
    expect(() => buildNav(readFixture, withoutEngine)).toThrow(
      "components/index.md lists engine.md, which does not exist",
    );
  });

  test("fails on a file in a directory the root index does not list", () => {
    expect(() => buildNav(readFixture, [...files, "extras/x.md"])).toThrow(
      "extras/x.md is in no directory that index.md lists",
    );
    expect(() => buildNav(readFixture, [...files, "loose.md"])).toThrow(
      "loose.md is in no directory that index.md lists",
    );
  });

  test("fails on an index entry it cannot read, quoting the line and the expected form", () => {
    const read = (file: string) =>
      file === "components/index.md" ? "# Components\n\n- [Engine](engine.md) - Runs the fixture\n" : readFixture(file);
    expect(() => buildNav(read, files)).toThrow(
      'components/index.md has an entry that cannot be read: "- [Engine](engine.md) - Runs the fixture". Write it as "* [Title](file.md) - description"',
    );
  });

  test("fails when a directory has no index", () => {
    const read = (file: string) => (file === "terms/index.md" ? undefined : readFixture(file));
    expect(() => buildNav(read, files)).toThrow("terms/index.md does not exist");
  });
});

describe("loadNav", () => {
  test("reads a bundle folder from disk", () => {
    const nav = loadNav(fixture);
    expect(nav.map((d) => d.dir)).toEqual(["components", "schemas", "interfaces", "runbooks", "decisions", "terms"]);
    expect(nav[5].pages[0].slug).toBe("run");
  });
});
