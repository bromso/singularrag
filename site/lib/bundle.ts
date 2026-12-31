import { readdirSync } from "node:fs";
import path from "node:path";

/** The bundle folder, absolute. `SITE_BUNDLE_DIR` is relative to `site/`. */
export function bundleRoot(): string {
  return path.resolve(process.cwd(), process.env.SITE_BUNDLE_DIR ?? "../knowledge");
}

/** Every Markdown file of the bundle, as a path relative to its root with forward slashes, sorted. */
export function bundleFiles(root: string): string[] {
  return (readdirSync(root, { recursive: true }) as string[])
    .map((file) => file.split(path.sep).join("/"))
    .filter((file) => file.endsWith(".md") && !file.startsWith("__fixtures__/"))
    .sort();
}

/** The addresses of the site's own pages: `content/get-started.mdx` is "/docs/get-started". */
export function sitePages(contentDir = path.resolve("content")): string[] {
  return readdirSync(contentDir)
    .filter((name) => /\.mdx?$/.test(name))
    .map((name) => `/docs/${name.replace(/\.mdx?$/, "")}`)
    .sort();
}
