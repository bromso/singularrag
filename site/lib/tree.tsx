import type * as PageTree from "fumadocs-core/page-tree";
import type { NavDir } from "./nav";
import { type Status, statusView } from "./status";

/** A page's title for the sidebar, with its status badge as text when it has one. */
function label(title: string, status: Status | undefined) {
  const badge = status ? statusView({ status }).badge : undefined;
  if (!badge) return title;
  return (
    <>
      {`${title} `}
      <span className="ms-auto rounded border px-1 text-xs text-fd-muted-foreground">{badge}</span>
    </>
  );
}

/** The sidebar: the overview, then the directories in index order, then the log. */
export function buildTree(
  nav: NavDir[],
  statusOf: (dir: string, slug: string) => Status | undefined,
): PageTree.Root {
  return {
    name: "singularrag",
    children: [
      { type: "page", name: "Overview", url: "/docs" },
      { type: "page", name: "Get started", url: "/docs/get-started" },
      ...nav.map(
        (dir): PageTree.Folder => ({
          type: "folder",
          name: dir.title,
          index: { type: "page", name: dir.title, url: `/docs/${dir.dir}` },
          children: dir.pages.map(
            (page): PageTree.Item => ({
              type: "page",
              name: label(page.title, statusOf(dir.dir, page.slug)),
              url: `/docs/${dir.dir}/${page.slug}`,
            }),
          ),
        }),
      ),
      { type: "page", name: "Log", url: "/docs/log" },
    ],
  };
}
