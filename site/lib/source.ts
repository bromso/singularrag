import { bundle, pages } from "collections/server";
import { loader } from "fumadocs-core/source";

export const source = loader({
  baseUrl: "/docs",
  source: { bundle: bundle.toFumadocsSource(), pages: pages.toFumadocsSource() },
});
