import { sourceLinks } from "@/lib/sources";
import { type StatusInput, statusView } from "@/lib/status";
import { DocsDescription, DocsTitle } from "fumadocs-ui/layouts/docs/page";

export interface ConceptData extends StatusInput {
  type: string;
  title: string;
  description: string;
  resource?: string;
  sources?: { resource: string; title?: string }[];
  tags?: string[];
}

/** The header every concept page starts with: what kind of concept it is and how far to trust it. */
export function ConceptHeader({ concept }: { concept: ConceptData }) {
  const view = statusView(concept);
  const links = sourceLinks(concept);
  return (
    <div className="flex flex-col gap-3 border-b pb-6">
      <p className="text-sm font-medium text-fd-muted-foreground">{concept.type}</p>
      <DocsTitle>{concept.title}</DocsTitle>
      <DocsDescription className="mb-0">{concept.description}</DocsDescription>
      {view.banner ? (
        <p role="note" aria-label="Status" className="rounded-md border bg-fd-card px-3 py-2 text-sm font-medium">
          {view.banner}
        </p>
      ) : null}
      {view.line ? <p className="text-sm text-fd-muted-foreground">{view.line}</p> : null}
      {concept.tags?.length ? (
        <ul aria-label="Tags" className="flex flex-wrap gap-2 text-sm">
          {concept.tags.map((tag) => (
            <li key={tag} className="rounded border px-2 py-0.5 text-fd-muted-foreground">
              {tag}
            </li>
          ))}
        </ul>
      ) : null}
      {links.length ? (
        <ul aria-label="Sources" className="flex flex-col gap-1 text-sm">
          {links.map((link) => (
            <li key={link.href}>
              <a href={link.href} className="underline">
                {link.text}
              </a>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
