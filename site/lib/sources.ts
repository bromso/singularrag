export const REPO_URL = "https://github.com/bromso/singularrag";

export interface SourceEntry {
  resource: string;
  title?: string;
}

export interface SourceLink {
  href: string;
  text: string;
}

const isWeb = (resource: string) => /^https?:\/\//.test(resource);

/** Links to the code a concept describes: its `resource` first, then each of its `sources`. */
export function sourceLinks(
  input: { resource?: string; sources?: SourceEntry[] },
  repoUrl: string = REPO_URL,
): SourceLink[] {
  const entries: SourceEntry[] = [];
  if (input.resource) entries.push({ resource: input.resource });
  entries.push(...(input.sources ?? []));
  return entries.map((entry) => ({
    href: isWeb(entry.resource) ? entry.resource : `${repoUrl}/blob/main/${entry.resource}`,
    text: entry.title ?? entry.resource,
  }));
}
