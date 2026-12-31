import path from "node:path";
import { fileURLToPath } from "node:url";
import { createMDX } from "fumadocs-mdx/next";

// The bundle lives beside the app, so the repository root is the build root.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const basePath = process.env.SITE_BASE_PATH ?? "";

/** @type {import('next').NextConfig} */
const config = {
  reactStrictMode: true,
  output: "export",
  basePath,
  trailingSlash: true,
  images: { unoptimized: true },
  turbopack: { root },
  outputFileTracingRoot: root,
  env: { NEXT_PUBLIC_BASE_PATH: basePath },
};

export default createMDX()(config);
