import path from "node:path";

export type Resolved =
  | { kind: "external" }
  | { kind: "page"; url: string }
  | { kind: "missing"; target: string };

const EXTERNAL = /^([a-z][a-z0-9+.-]*:|#|\/)/i;

/** The site address of a bundle file: "components/store.md" is "/docs/components/store". */
function urlOf(file: string): string {
  const slug = file.replace(/\.md$/, "").replace(/(^|\/)index$/, "");
  return slug === "" ? "/docs" : `/docs/${slug}`;
}

/**
 * Where a link written in a bundle file leads on the site. `fromFile` and `pages` are paths
 * relative to the bundle root. The address carries no base path: the framework adds it.
 */
export function resolveLink(href: string, fromFile: string, pages: ReadonlySet<string>): Resolved {
  if (EXTERNAL.test(href)) return { kind: "external" };

  const hash = href.indexOf("#");
  const anchor = hash === -1 ? "" : href.slice(hash);
  const written = hash === -1 ? href : href.slice(0, hash);
  const target = path.posix.normalize(path.posix.join(path.posix.dirname(fromFile), written));

  const asDirectory = `${target.replace(/\/$/, "")}/index.md`;
  const file = target.endsWith(".md") ? target : asDirectory;
  if (!pages.has(file)) return { kind: "missing", target: target.endsWith(".md") ? target : asDirectory };
  return { kind: "page", url: `${urlOf(file)}${anchor}` };
}

interface LinkNode {
  type: string;
  url?: string;
  position?: { start: { line: number } };
  children?: LinkNode[];
}

/** A remark plugin that rewrites the relative links of bundle files and stops the build on a dead one. */
export function remarkBundleLinks(options: { root: string; pages: ReadonlySet<string> }) {
  return (tree: unknown, file: { path: string }) => {
    const from = path.relative(options.root, file.path).split(path.sep).join("/");
    if (from.startsWith("..")) return;

    const visit = (node: LinkNode) => {
      if ((node.type === "link" || node.type === "definition") && typeof node.url === "string") {
        const resolved = resolveLink(node.url, from, options.pages);
        if (resolved.kind === "missing") {
          const line = node.position?.start.line ?? 0;
          throw new Error(`${from}:${line} links to ${node.url}, which is no page of the bundle`);
        }
        if (resolved.kind === "page") node.url = resolved.url;
      }
      for (const child of node.children ?? []) visit(child);
    };
    visit(tree as LinkNode);
  };
}
