import { loadNav } from "@/lib/nav";
import { source } from "@/lib/source";
import type { Status } from "@/lib/status";
import { buildTree } from "@/lib/tree";
import { DocsLayout } from "fumadocs-ui/layouts/docs";
import type { ReactNode } from "react";

function statusOf(dir: string, slug: string): Status | undefined {
  const data = source.getPage([dir, slug])?.data as { status?: Status } | undefined;
  return data?.status;
}

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <DocsLayout tree={buildTree(loadNav(), statusOf)} nav={{ title: "singularrag" }}>
      {children}
    </DocsLayout>
  );
}
