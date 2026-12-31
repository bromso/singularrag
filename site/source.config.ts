import { defineConfig, defineDocs } from "fumadocs-mdx/config";
import { z } from "zod";
import { bundleFiles, bundleRoot } from "./lib/bundle";
import { remarkBundleLinks } from "./lib/links";

// Index files and the log have no concept frontmatter; their title comes from their first heading.
const listing = z.looseObject({ title: z.string().default(""), description: z.string().optional() });

export const bundle = defineDocs({
  dir: process.env.SITE_BUNDLE_DIR ?? "../knowledge",
  docs: {
    files: ["**/*.md", "!__fixtures__/**"],
    schema: listing,
  },
});

const root = bundleRoot();

export default defineConfig({
  mdxOptions: {
    remarkPlugins: [() => remarkBundleLinks({ root, pages: new Set(bundleFiles(root)) })],
  },
});
