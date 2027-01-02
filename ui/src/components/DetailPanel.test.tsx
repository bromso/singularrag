import { afterEach, expect, mock, test } from "bun:test";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import type { MapConfig, TreeSymbol } from "../api/types";
import type { FileRow, SymbolRow } from "../lib/join";
import { DetailPanel } from "./DetailPanel";

afterEach(cleanup);

const map: MapConfig = { pin: [], exclude: [], note: [], boundary: [], deny: { extra_patterns: [] } };
const sym = (id: number, name: string, kind: string, line: number, signature: string, refs?: string[]): SymbolRow => ({
  key: `prisma/schema.prisma::${name}`, status: "untouched", item: null, moved: false,
  symbol: { id, name, kind, line_start: line, line_end: line, signature, ...(refs ? { refs } : {}) } as TreeSymbol,
});
const fileDefault: FileRow = {
  path: "prisma/schema.prisma", lang: "prisma", served: 0, cut: 0, expandedByDefault: false,
  symbols: [
    sym(4, "user", "table", 1, "table user (1 columns)"),
    sym(1, "website", "table", 10, "table website (2 columns, model Website)"),
    sym(2, "website.website_id", "column", 11, "String @id @map(\"website_id\") @db.Uuid"),
    sym(3, "website.user_id", "column", 12, "String? @map(\"user_id\") @db.Uuid", ["user"]),
  ],
};
const rec = (id: number, name: string, kind: string, line: number, end: number, signature: string, refs?: string[]): SymbolRow => ({
  key: `fixtures/invoices.json::${name}`, status: "untouched", item: null, moved: false,
  symbol: { id, name, kind, line_start: line, line_end: end, signature, ...(refs ? { refs } : {}) } as TreeSymbol,
});
const records: FileRow = {
  path: "fixtures/invoices.json", lang: "json", served: 0, cut: 0, expandedByDefault: false,
  symbols: [
    rec(21, "Invoice", "type", 2, 8, "inferred"),
    rec(22, "Invoice.id", "field", 3, 3, "integer"),
    rec(23, "Invoice.customer", "field", 4, 4, "Invoice.Customer", ["Invoice.Customer"]),
    rec(24, "Invoice.Customer", "type", 4, 4, "inferred"),
    rec(25, "Invoice.Customer.name", "field", 4, 4, "string"),
  ],
};
const file = fileDefault;
const noop = () => {};

function renderPanel(row: SymbolRow, file: FileRow = fileDefault) {
  const onFocusSection = mock((_path: string, _name: string, _id?: number) => {});
  const r = render(
    <DetailPanel row={{ kind: "symbol", path: file.path, file, symbol: row }} map={map} entities={null}
      onFocusEntity={noop} onFocusSection={onFocusSection} onPin={noop} onExclude={noop} onNote={noop} onRemoveAgentNote={noop}
      blast={null} blastLoading={false} onToggleBlast={noop} expandedPath={null} onToggleExpand={noop}
      onAddBoundary={noop} onRemoveBoundary={noop} />,
  );
  return { ...r, onFocusSection };
}

test("a table lists its columns with a button to each foreign key's table", async () => {
  const { container, onFocusSection } = renderPanel(file.symbols[1]);
  const list = screen.getByRole("list", { name: "Columns" });
  const items = within(list).getAllByRole("listitem");
  expect(items.map((li) => li.querySelector("code")?.textContent)).toEqual(["website_id", "user_id"]);
  expect(items[1].textContent).toContain("String? @map(\"user_id\") @db.Uuid");
  await userEvent.click(within(list).getByRole("button", { name: "References user" }));
  expect(onFocusSection).toHaveBeenCalledWith("prisma/schema.prisma", "user");
  expect((await axe.run(container)).violations).toEqual([]);
});

test("a column links back to its table and to the table it references", async () => {
  const { container, onFocusSection } = renderPanel(file.symbols[3]);
  await userEvent.click(screen.getByRole("button", { name: "Table website" }));
  expect(onFocusSection).toHaveBeenCalledWith("prisma/schema.prisma", "website");
  expect(screen.getByRole("button", { name: "References user" })).toBeTruthy();
  expect(screen.queryByRole("list", { name: "Columns" })).toBeNull();
  expect((await axe.run(container)).violations).toEqual([]);
});

test("a table with no columns says so", () => {
  renderPanel(file.symbols[0]);
  expect(screen.getByRole("heading", { name: "Columns" })).toBeTruthy();
  expect(screen.getByText("No columns.")).toBeTruthy();
});

test("a function shows neither section", () => {
  renderPanel(sym(9, "getWebsite", "function", 3, "export function getWebsite(websiteId: string)"));
  expect(screen.queryByRole("heading", { name: "Columns" })).toBeNull();
  expect(screen.queryByRole("button", { name: /^Table / })).toBeNull();
});

test("a column without a table prefix renders no table button", () => {
  renderPanel(sym(11, "orphan", "column", 20, "String"));
  expect(screen.queryByRole("button", { name: /^Table / })).toBeNull();
});

test("an inferred type lists its own fields, with a button to a nested type", async () => {
  const { container, onFocusSection } = renderPanel(records.symbols[0], records);
  const list = screen.getByRole("list", { name: "Fields" });
  const items = within(list).getAllByRole("listitem");
  expect(items.map((li) => li.querySelector("code")?.textContent)).toEqual(["id", "customer"]);
  expect(items[0].textContent).toContain("integer");
  await userEvent.click(within(list).getByRole("button", { name: "References Invoice.Customer" }));
  expect(onFocusSection).toHaveBeenCalledWith("fixtures/invoices.json", "Invoice.Customer");
  expect(container.querySelector("[data-badge]")?.textContent).toBe("inferred");
  expect(screen.queryByRole("heading", { name: "Columns" })).toBeNull();
  expect((await axe.run(container)).violations).toEqual([]);
});

test("a nested type lists only its own fields", () => {
  renderPanel(records.symbols[3], records);
  const items = within(screen.getByRole("list", { name: "Fields" })).getAllByRole("listitem");
  expect(items.map((li) => li.querySelector("code")?.textContent)).toEqual(["name"]);
});

test("a field links back to its type and says it is inferred", async () => {
  const { container, onFocusSection } = renderPanel(records.symbols[1], records);
  await userEvent.click(screen.getByRole("button", { name: "Type Invoice" }));
  expect(onFocusSection).toHaveBeenCalledWith("fixtures/invoices.json", "Invoice");
  expect(container.querySelector("[data-badge]")?.textContent).toBe("inferred");
  expect((await axe.run(container)).violations).toEqual([]);
});

test("a table still lists columns and shows no inferred badge", () => {
  const { container } = renderPanel(file.symbols[1]);
  expect(screen.getByRole("list", { name: "Columns" })).toBeTruthy();
  expect(container.querySelector("[data-badge]")).toBeNull();
});

const guide: FileRow = {
  path: "docs/guide.md", lang: "markdown", served: 0, cut: 0, expandedByDefault: false,
  symbols: [
    { key: "docs/guide.md::Notes@3", status: "untouched", item: null, moved: false, symbol: { id: 31, name: "Notes", kind: "section", line_start: 3, line_end: 5, signature: "## Notes" } as TreeSymbol },
    { key: "docs/guide.md::Onboarding", status: "untouched", item: null, moved: false, symbol: { id: 32, name: "Onboarding", kind: "section", line_start: 7, line_end: 20, signature: "# Onboarding" } as TreeSymbol },
    { key: "docs/guide.md::Notes@12", status: "untouched", item: null, moved: false, symbol: { id: 33, name: "Notes", kind: "section", line_start: 12, line_end: 20, signature: "## Notes" } as TreeSymbol },
  ],
};

function renderWithText(row: Parameters<typeof DetailPanel>[0]["row"]) {
  const onFocusSection = mock(() => {});
  const load = mock(async () => ({
    path: "docs/guide.md", name: "Onboarding", kind: "section", tokens: 3, truncated: false, total_lines: 1,
    parts: [{ type: "text" as const, line_start: 7, line_end: 7, text: "# Onboarding" }, { type: "gap" as const, name: "Notes", line: 12 }],
  }));
  const r = render(
    <DetailPanel row={row} map={map} entities={null} onFocusEntity={noop} onFocusSection={onFocusSection}
      onPin={noop} onExclude={noop} onNote={noop} onRemoveAgentNote={noop} blast={null} blastLoading={false} onToggleBlast={noop}
      expandedPath={null} onToggleExpand={noop} onAddBoundary={noop} onRemoveBoundary={noop}
      passage={{ load, version: "v1" }} />,
  );
  return { ...r, onFocusSection, load };
}

test("a selected symbol shows its text, and a subsection's place goes to that very heading", async () => {
  const { container, onFocusSection, load } = renderWithText({ kind: "symbol", path: guide.path, file: guide, symbol: guide.symbols[1] } as never);
  expect(await screen.findByRole("region", { name: "Text" })).toBeTruthy();
  expect(load).toHaveBeenCalledWith("docs/guide.md", "Onboarding", 7);
  await userEvent.click(screen.getByRole("button", { name: "Subsection: Notes, line 12" }));
  // Two headings are named Notes: the one on line 12 is meant, by id.
  expect(onFocusSection).toHaveBeenCalledWith("docs/guide.md", "Notes", 33);
  expect((await axe.run(container)).violations).toEqual([]);
});

test("a selected file shows no text region", () => {
  const { load } = renderWithText({ kind: "file", path: guide.path, file: guide } as never);
  expect(screen.queryByRole("heading", { name: "Text" })).toBeNull();
  expect(load).not.toHaveBeenCalled();
});
