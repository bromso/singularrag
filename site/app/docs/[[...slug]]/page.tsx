import { type ConceptData, ConceptHeader } from "@/components/concept-header";
import { source } from "@/lib/source";
import { DocsBody, DocsDescription, DocsPage, DocsTitle } from "fumadocs-ui/layouts/docs/page";
import defaultMdxComponents from "fumadocs-ui/mdx";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

interface PageProps {
  params: Promise<{ slug?: string[] }>;
}

const isConcept = (data: object): data is ConceptData => "type" in data && "status" in data;

export default async function Page(props: PageProps) {
  const params = await props.params;
  const page = source.getPage(params.slug);
  if (!page) notFound();
  const Body = page.data.body;
  const body = <Body components={{ ...defaultMdxComponents }} />;

  if (isConcept(page.data)) {
    return (
      <DocsPage toc={page.data.toc} role="main">
        <ConceptHeader concept={page.data} />
        <DocsBody>{body}</DocsBody>
      </DocsPage>
    );
  }

  // An index file or the log: its own first heading is the page's title, and it needs no contents list.
  if (page.path.endsWith(".md")) {
    return (
      <DocsPage role="main" tableOfContent={{ enabled: false }} tableOfContentPopover={{ enabled: false }}>
        <DocsBody>{body}</DocsBody>
      </DocsPage>
    );
  }

  // A page of the site's own content.
  return (
    <DocsPage toc={page.data.toc} role="main">
      <DocsTitle>{page.data.title}</DocsTitle>
      <DocsDescription>{page.data.description}</DocsDescription>
      <DocsBody>{body}</DocsBody>
    </DocsPage>
  );
}

export function generateStaticParams() {
  return source.generateParams();
}

export async function generateMetadata(props: PageProps): Promise<Metadata> {
  const params = await props.params;
  const page = source.getPage(params.slug);
  if (!page) notFound();
  return { title: page.data.title, description: page.data.description };
}
