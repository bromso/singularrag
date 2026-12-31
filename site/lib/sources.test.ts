import { describe, expect, test } from "bun:test";
import { REPO_URL, sourceLinks } from "./sources";

describe("sourceLinks", () => {
  test("links the resource to the file on main, with the path as text", () => {
    expect(sourceLinks({ resource: "crates/singularrag-core/src/store/mod.rs" })).toEqual([
      {
        href: `${REPO_URL}/blob/main/crates/singularrag-core/src/store/mod.rs`,
        text: "crates/singularrag-core/src/store/mod.rs",
      },
    ]);
  });

  test("puts the resource first, then the sources in order, titled where they have a title", () => {
    const links = sourceLinks({
      resource: "src/a.rs",
      sources: [{ resource: "src/b.rs", title: "The lock" }, { resource: "Cargo.toml" }],
    });
    expect(links.map((l) => l.text)).toEqual(["src/a.rs", "The lock", "Cargo.toml"]);
    expect(links[1].href).toBe(`${REPO_URL}/blob/main/src/b.rs`);
  });

  test("leaves a web address as it is", () => {
    expect(sourceLinks({ sources: [{ resource: "https://example.org/spec", title: "Spec" }] })).toEqual([
      { href: "https://example.org/spec", text: "Spec" },
    ]);
  });

  test("returns nothing for a concept with neither", () => {
    expect(sourceLinks({})).toEqual([]);
  });

  test("uses the repository address it is given", () => {
    expect(sourceLinks({ resource: "a.rs" }, "https://example.org/repo")[0].href).toBe(
      "https://example.org/repo/blob/main/a.rs",
    );
  });
});
