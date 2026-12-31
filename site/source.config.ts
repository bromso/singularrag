import { defineConfig, defineDocs } from "fumadocs-mdx/config";
import { z } from "zod";

// Index files and the log have no concept frontmatter; their title comes from their first heading.
const listing = z.looseObject({ title: z.string().default(""), description: z.string().optional() });

export const bundle = defineDocs({
  dir: process.env.SITE_BUNDLE_DIR ?? "../knowledge",
  docs: {
    files: ["**/*.md", "!__fixtures__/**"],
    schema: listing,
  },
});

export default defineConfig();
