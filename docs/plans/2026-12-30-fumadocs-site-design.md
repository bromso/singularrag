# Fumadocs site: design

Date: 2026-12-30. Status: approved in conversation, awaiting review of this file.
Phase 2 of the knowledge bundle. Its contract is section 8 of
[the bundle design](2026-10-30-okf-bundle-design.md); this design amends item 3 of that section.

## 1. Purpose

A public, statically exported site that presents singularrag to other people: what it is, how to
run it, and how it is built. The bundle in `knowledge/` is already readable raw on GitHub and by
agents. The site adds a landing page, an install path, navigation, search, and a visible status on
every concept.

The site is a reading surface. Nothing in it is a second source of truth, and it never writes to
`knowledge/`.

Success: a visitor can go from the landing page to a running UI with the Get started page, can
find any concept by search or navigation, and can tell on every concept page whether a person has
verified it.

## 2. Decisions taken

| question | decision |
|---|---|
| Who it is for | the public; deployed, not local-only |
| Concepts with `status: draft` | published, with a banner and a sidebar badge |
| Content beyond the bundle | a landing page and one Get started page |
| Hosting | GitHub Pages, deployed on merge to `main` |
| Framework | Next.js 16 static export with Fumadocs 16.8 and Fumadocs MDX 14 |
| How the bundle is read | in place from `../knowledge`, no copy |
| Page templates | one concept template, not six (amends bundle design section 8, item 3) |

## 3. Location, sources and addresses

`site/` at the repository root, with its own `package.json` and `bun.lock`, installed and run with
Bun. It stands beside `ui/` and shares no workspace with it.

**Bundle source.** Fumadocs reads `../knowledge` with the pattern `**/*.md`, excluding
`__fixtures__/**`. The OKF frontmatter is the page schema: `type` (one of the six), `title`,
`description`, `status`, and the optional `verified`, `resource`, `sources`, `tags`, `generated`.
The `index.md` files and `log.md` carry no concept frontmatter and are read with a second, looser
schema; their title comes from their first heading.

**Site-only source.** `site/content/get-started.mdx`. The landing page is a React page in the
app, not content.

**Addresses.**

| address | shows |
|---|---|
| `/` | landing page |
| `/docs` | the bundle's root `index.md` |
| `/docs/get-started` | install, index a folder, open the UI |
| `/docs/<directory>` | that directory's `index.md` listing, for each of the six |
| `/docs/<directory>/<slug>` | one concept |
| `/docs/log` | the bundle's `log.md` |

**Base path.** GitHub Pages serves the project at `bromso.github.io/singularrag`. The prefix comes
from one environment variable, `SITE_BASE_PATH`, empty by default. Local runs and a later custom
domain need no code change.

## 4. Units

Four pure functions in `site/lib/`, each with its own tests, wired into Fumadocs in one place
(`site/lib/source.ts` and `site/source.config.ts`).

**`nav.ts`.** Input: the text of a directory's `index.md`. Output: the ordered pages of that
directory, taken from the generated list in the file. The six directories appear in the order the
root index lists them. Get started sits above them and Log below. No `meta.json` exists anywhere.
A concept file that no index lists is an error, and so is a listed file that does not exist.

**`links.ts`.** Rewrites relative links that point into the bundle: a sibling file (`store.md`),
another directory (`../terms/seed.md`), an anchor (`store.md#invariants`), a directory
(`decisions/`). The result is a site address with the base path. A relative link that resolves to
no page is an error naming the file, the link and the line. External links are untouched. It runs
as a remark plugin over a pure core function.

**`status.ts`.** Input: a concept's frontmatter. Output: what to display.

| status | page | sidebar and search results |
|---|---|---|
| `draft` | banner: "Draft. Not yet verified against the code." | badge with the text "Draft" |
| `stable` | a line with who verified it and when | none |
| `deprecated` | banner: "Deprecated." | badge with the text "Deprecated" |

The site has no "stale" state. A stale stable concept fails the lint, and the build runs the lint
first, so a stale page is never built.

**`sources.ts`.** Turns `resource` and each `sources` entry into a link to that path on GitHub at
`main`, with the entry's `title` as the link text where it has one.

**Concept template.** One template for all six types. Its header shows the type, title,
description, status, tags and source links. The body renders as written. The fixed headings the
lint enforces per type form the on-page contents list. A type that later needs its own layout gets
one then.

## 5. Landing page, Get started, search, look, accessibility

**Landing page.** One screen: the one-line description; three statements of what a person gets (a
ranked map, a knowledge graph with Journeys, a retrieval panel with provenance); one screenshot of
the UI; links to Get started and to `/docs`. The screenshot is taken from the UI running on a
checked-in fixture corpus and is committed under `site/public/`. It is never taken on a personal
or private corpus.

**Get started.** One page, three steps: build the binary, index a folder, open the UI. One
paragraph says what Ollama adds and that the tool works without it. The commands are those in the
README. This is the only prose on the site with no staleness gate, which is why it is one page.

**Search.** Fumadocs' static search: the index is built at export time and queried in the
browser. Title and description are their own fields and rank above body text. Drafts are included
and carry their badge in the results.

**Look.** The stock Fumadocs UI theme, light and dark, with its neutral preset. The `ui/` tokens
are neutral (its primary is a grey), so the site takes no accent colour from them. No custom
components, animation or illustration.

**Accessibility.** Fumadocs supplies the skip link, landmarks and keyboard navigation. In
addition: the status banner is a labelled note (`role="note"` with an accessible name), never
colour alone; badges are text; the screenshot has alt text that describes what it shows. The tests
run axe on three exported pages.

## 6. Build, checks and deployment

**Commands in `site/`.** `bun install`, `bun run dev`, `bun run typecheck`, `bun test`,
`bun run build`. The build runs `bun ../knowledge/lint.ts --check` first and stops on a
non-conformant bundle, then writes the export to `site/out`. It does not pass `--with-binary`; the
existing CI job covers that comparison, and the site must not need a Rust build.

**Workflow `.github/workflows/site.yml`.**

- On a pull request that touches `site/**` or `knowledge/**`: install with the frozen lockfile,
  typecheck, test, build. No deployment.
- On a push to `main` that touches those paths: the same steps, then publish `site/out` to GitHub
  Pages.
- Full history is checked out, because the lint reads commit dates.
- `SITE_BASE_PATH` is `/singularrag`.

**Local check before a push.** The four site steps join the full local recipe, and the
maintenance runbook in the bundle records them.

**Outside the repository.** GitHub Pages must be enabled for the repository with "GitHub Actions"
as its source. This is the owner's setting to change. Until it is on, the deploy step fails and
the build steps pass.

## 7. Errors

| condition | result |
|---|---|
| the bundle lint reports an error | build stops with the lint's output |
| a concept's frontmatter does not match the schema | build stops, naming the file and field |
| a concept no `index.md` lists, or a listed file that is missing | build stops, naming both paths |
| a relative link that resolves to no page | build stops, naming the file, link and line |

A page is built correctly or the build fails. Nothing is skipped silently.

## 8. Testing

- **Unit tests, written first.** `nav.ts` against a real `index.md` and broken ones; `links.ts`
  for each link shape in section 4, with and without a base path; `status.ts` for the three
  statuses; `sources.ts` for `resource` and `sources`.
- **Fixture.** The tests use the lint's conformant fixture bundle
  (`knowledge/__fixtures__/conformant/knowledge`), so the site and the lint agree on what a valid
  bundle is.
- **One build test.** Export the site from the fixture bundle. Assert that the expected pages
  exist, that a draft page contains the banner text, and that no built page contains a link ending
  in `.md`.
- **Accessibility.** axe on the exported landing page, one directory listing and one concept page.
- **Not tested.** Fumadocs' own components, and the look.

## 9. Non-goals

A custom theme or brand. Guides beyond Get started. Versioned docs. Translations. Editing concepts
from the site. An `llms.txt` or other agent-facing output; agents read the bundle directly. A
custom domain, preview deployments and analytics. Publishing the specs, plans or the eval record.
Any change to files in `knowledge/` other than the runbook addition in section 6.

## 10. Open points

- The exact wording of the landing page's three statements and of the banner is proposed here and
  is the owner's to change at review.
- Whether a draft badge in search results is possible with the stock search dialog is to be
  confirmed against the Fumadocs documentation in the plan. If it is not, drafts stay searchable
  and the badge appears on the page only.
