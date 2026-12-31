import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { bundleFiles, bundleRoot } from "./bundle";

export interface NavEntry {
  title: string;
  href: string;
  description: string;
}

export interface Listing {
  title: string;
  entries: NavEntry[];
  /** List lines that carry a link but are not in the generated form, so they are no entry. */
  unread: string[];
}

export interface NavPage {
  slug: string;
  title: string;
  description: string;
}

export interface NavDir {
  dir: string;
  title: string;
  pages: NavPage[];
}

const MARKER = "<!-- generated -->";
// The index generator escapes brackets in a title as \[ and \], so an escaped character counts as part of it.
const ENTRY = /^\* \[((?:\\.|[^\]\\])+)\]\(([^)]+)\) - (.*)$/;

const LIST_LINK = /^\s*[-*+]\s+\[/;

function mustBeRead(file: string, listing: Listing): void {
  if (listing.unread.length === 0) return;
  throw new Error(
    `${file} has an entry that cannot be read: "${listing.unread[0]}". Write it as "* [Title](file.md) - description"`,
  );
}

/** The title and the generated list of an `index.md`. In the root index only the part after the marker counts. */
export function parseListing(markdown: string): Listing {
  const title = /^# (.+)$/m.exec(markdown)?.[1].trim() ?? "";
  const at = markdown.indexOf(MARKER);
  const list = at === -1 ? markdown : markdown.slice(at + MARKER.length);
  const entries: NavEntry[] = [];
  const unread: string[] = [];
  for (const raw of list.split("\n")) {
    const line = raw.trimEnd();
    const match = ENTRY.exec(line);
    if (match) entries.push({ title: match[1].replace(/\\([\[\]])/g, "$1"), href: match[2], description: match[3] });
    else if (LIST_LINK.test(line)) unread.push(line.trim());
  }
  return { title, entries, unread };
}

/**
 * The ordered navigation of a bundle: its directories in the order of the root index, and each
 * directory's pages in the order of its own index. An index and the files beside it must agree.
 */
export function buildNav(read: (file: string) => string | undefined, files: string[]): NavDir[] {
  const root = read("index.md");
  if (root === undefined) throw new Error("index.md does not exist");

  const rootListing = parseListing(root);
  mustBeRead("index.md", rootListing);
  const listed = rootListing.entries;
  const dirs = listed.map((entry) => entry.href.replace(/\/$/, ""));
  for (const file of files) {
    if (file === "index.md" || file === "log.md") continue;
    if (!dirs.includes(file.split("/")[0]) || !file.includes("/")) {
      throw new Error(`${file} is in no directory that index.md lists`);
    }
  }

  return listed.map((entry) => {
    const dir = entry.href.replace(/\/$/, "");
    const indexFile = `${dir}/index.md`;
    const index = read(indexFile);
    if (index === undefined) throw new Error(`${indexFile} does not exist`);

    const listing = parseListing(index);
    mustBeRead(indexFile, listing);
    const concepts = files.filter((f) => f.startsWith(`${dir}/`) && f !== indexFile);
    for (const listed of listing.entries) {
      if (!concepts.includes(`${dir}/${listed.href}`)) {
        throw new Error(`${indexFile} lists ${listed.href}, which does not exist`);
      }
    }
    for (const concept of concepts) {
      if (!listing.entries.some((e) => `${dir}/${e.href}` === concept)) {
        throw new Error(`${concept} is not listed in ${indexFile}`);
      }
    }

    return {
      dir,
      title: listing.title,
      pages: listing.entries.map((e) => ({
        slug: e.href.replace(/\.md$/, ""),
        title: e.title,
        description: e.description,
      })),
    };
  });
}

/** The navigation of the bundle folder on disk. */
export function loadNav(root: string = bundleRoot()): NavDir[] {
  const read = (file: string) => {
    const full = path.join(root, file);
    return existsSync(full) ? readFileSync(full, "utf8") : undefined;
  };
  const concepts = bundleFiles(root).filter((file) => file !== "index.md" && file !== "log.md");
  return buildNav(read, concepts);
}
