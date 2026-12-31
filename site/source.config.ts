import { pageSchema } from "fumadocs-core/source/schema";
import { defineConfig, defineDocs } from "fumadocs-mdx/config";
import { z } from "zod";
import { bundleFiles, bundleRoot, sitePages } from "./lib/bundle";
import { remarkBundleLinks } from "./lib/links";

const stamp = z.object({ by: z.string(), at: z.union([z.string(), z.date()]) });

/** The OKF frontmatter of a concept. A file that does not match stops the build. */
const conceptSchema = pageSchema
  .extend({
    type: z.enum(["Component", "Schema", "Interface", "Runbook", "Decision", "Term"]),
    description: z.string(),
    status: z.enum(["draft", "stable", "deprecated"]),
    verified: z.array(stamp).optional(),
    generated: stamp.optional(),
    resource: z.string().optional(),
    sources: z.array(z.object({ resource: z.string(), title: z.string().optional() })).optional(),
    tags: z.array(z.string()).optional(),
  })
  .loose();

// Index files and the log have no concept frontmatter; their title comes from their first heading.
const listing = z.looseObject({ title: z.string().default(""), description: z.string().optional() });
const isListing = (file: string) => /(^|\/)(index|log)\.md$/.test(file);

export const bundle = defineDocs({
  dir: process.env.SITE_BUNDLE_DIR ?? "../knowledge",
  docs: {
    files: ["**/*.md", "!__fixtures__/**"],
    schema: (ctx) => (isListing(ctx.path) ? listing : conceptSchema),
  },
});

/** The site's own pages. They are not part of the bundle and have no staleness gate. */
export const pages = defineDocs({ dir: "content" });

const root = bundleRoot();

export default defineConfig({
  mdxOptions: {
    remarkPlugins: [
      () =>
        remarkBundleLinks({
          root,
          pages: new Set(bundleFiles(root)),
          // The site's own pages link into the repository's bundle, so their links are checked
          // only when that is the bundle being built, not a fixture.
          sitePages: process.env.SITE_BUNDLE_DIR === undefined ? new Set(sitePages()) : undefined,
        }),
    ],
  },
});
