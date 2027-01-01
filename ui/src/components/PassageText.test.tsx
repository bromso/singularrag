import { afterEach, expect, mock, test } from "bun:test";
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import type { Passage, PassageResult } from "../api/types";
import { PassageText } from "./PassageText";

afterEach(cleanup);

const passage = (over: Partial<Passage> = {}): Passage => ({
  path: "docs/guide.md", name: "Onboarding", kind: "section",
  parts: [
    { type: "text", line_start: 6, line_end: 8, text: "# Onboarding\n\nIntro, å ä ö." },
    { type: "gap", name: "Accounts", line: 14 },
    { type: "text", line_start: 20, line_end: 20, text: "Between the subsections." },
  ],
  tokens: 12, truncated: false, total_lines: 4, ...over,
});

/** A load the test resolves by hand, to order the answers. */
function deferred() {
  let resolve!: (r: PassageResult) => void;
  let reject!: (e: Error) => void;
  const promise = new Promise<PassageResult>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

function renderText(load: (path: string, name: string, line: number) => Promise<PassageResult>, props: Partial<{ name: string; line: number; version: string }> = {}) {
  const onGap = mock(() => {});
  const ui = (p: typeof props) => <PassageText path="docs/guide.md" name={p.name ?? "Onboarding"} line={p.line ?? 6} version={p.version ?? "v1"} load={load} onGap={onGap} />;
  const r = render(ui(props));
  return { ...r, onGap, again: (p: typeof props) => r.rerender(ui(p)) };
}

test("the text is shown line by line with numbers that are not read out or copied", async () => {
  const { container } = renderText(async () => passage());
  const region = await screen.findByRole("region", { name: "Text" });
  expect(region.getAttribute("tabindex")).toBe("0");
  const lines = [...region.querySelectorAll("[data-line]")];
  expect(lines.map((l) => l.textContent)).toEqual(["# Onboarding", "", "Intro, å ä ö.", "Between the subsections."]);
  const numbers = [...region.querySelectorAll("[data-line-number]")];
  expect(numbers.map((n) => n.textContent)).toEqual(["6", "7", "8", "20"]);
  for (const n of numbers) {
    expect(n.getAttribute("aria-hidden")).toBe("true");
    expect(n.className).toContain("select-none");
  }
  expect(screen.getByRole("heading", { name: "Text" })).toBeTruthy();
  expect((await axe.run(container)).violations).toEqual([]);
});

test("corpus text is never interpreted as markup", async () => {
  const hostile = "<img src=x onerror=\"alert(1)\"> **bold** <script>alert(2)</script>";
  renderText(async () => passage({ parts: [{ type: "text", line_start: 1, line_end: 1, text: hostile }] }));
  const region = await screen.findByRole("region", { name: "Text" });
  expect(region.querySelector("img, script, strong, b")).toBeNull();
  expect(region.querySelector("[data-line]")?.textContent).toBe(hostile);
});

test("a subsection's place is a button that goes to it", async () => {
  const { onGap } = renderText(async () => passage());
  await userEvent.click(await screen.findByRole("button", { name: "Subsection: Accounts, line 14" }));
  expect(onGap).toHaveBeenCalledWith({ type: "gap", name: "Accounts", line: 14 });
});

test.each([
  ["changed", "This file changed since it was indexed. The text will show after the next refresh."],
  ["withheld", "Values in data and config files are not shown."],
  ["not_indexed", "This symbol is not in the index."],
] as const)("an unavailable passage (%s) is one plain sentence", async (unavailable, sentence) => {
  const { container } = renderText(async () => ({ unavailable }));
  expect(await screen.findByText(sentence)).toBeTruthy();
  expect(screen.queryByRole("region", { name: "Text" })).toBeNull();
  expect((await axe.run(container)).violations).toEqual([]);
});

test("a cut passage says how much is shown", async () => {
  const text = Array.from({ length: 400 }, (_, i) => `line ${i + 1}`).join("\n");
  renderText(async () => passage({ parts: [{ type: "text", line_start: 1, line_end: 400, text }], truncated: true, total_lines: 1240 }));
  expect(await screen.findByText("Showing the first 400 of 1,240 lines.")).toBeTruthy();
});

test("loading is announced politely and does not move focus", async () => {
  const d = deferred();
  const before = document.createElement("button");
  document.body.append(before);
  before.focus();
  const { container } = renderText(() => d.promise);
  const status = screen.getByRole("status");
  expect(status.textContent).toBe("Loading text…");
  expect(document.activeElement).toBe(before);
  expect((await axe.run(container)).violations).toEqual([]);
  await act(async () => { d.resolve(passage()); });
  expect(await screen.findByRole("region", { name: "Text" })).toBeTruthy();
  expect(document.activeElement).toBe(before);
  before.remove();
});

test("an answer for a symbol that is no longer selected is never shown", async () => {
  const first = deferred();
  const second = deferred();
  const load = mock((_p: string, name: string) => (name === "Onboarding" ? first.promise : second.promise));
  const { again } = renderText(load);
  again({ name: "Laptop", line: 18 });
  // The old symbol's text is gone at once, before either answer.
  expect(screen.getByRole("status").textContent).toBe("Loading text…");
  await act(async () => { second.resolve(passage({ name: "Laptop", parts: [{ type: "text", line_start: 18, line_end: 18, text: "Order the laptop." }] })); });
  await act(async () => { first.resolve(passage()); });
  const region = screen.getByRole("region", { name: "Text" });
  expect(region.textContent).toContain("Order the laptop.");
  expect(region.textContent).not.toContain("Intro, å ä ö.");
});

test("a failed request can be retried", async () => {
  let calls = 0;
  const load = mock(async () => { if (calls++ === 0) throw new Error("boom"); return passage(); });
  const { container } = renderText(load);
  expect((await screen.findByRole("alert")).textContent).toBe("The text could not be loaded.");
  expect((await axe.run(container)).violations).toEqual([]);
  await userEvent.click(screen.getByRole("button", { name: "Retry" }));
  expect(await screen.findByRole("region", { name: "Text" })).toBeTruthy();
  expect(load).toHaveBeenCalledTimes(2);
});

test("the text reloads when the index changes, keeping the old text until the answer", async () => {
  const next = deferred();
  let calls = 0;
  const load = mock(() => (calls++ === 0 ? Promise.resolve<PassageResult>(passage()) : next.promise));
  const { again } = renderText(load);
  await screen.findByRole("region", { name: "Text" });
  again({ version: "v2" });
  expect(load).toHaveBeenCalledTimes(2);
  expect(screen.getByRole("region", { name: "Text" }).textContent).toContain("Intro, å ä ö.");
  await act(async () => { next.resolve({ unavailable: "changed" }); });
  expect(screen.getByText(/This file changed since it was indexed/)).toBeTruthy();
});

test("a passage cut inside a long line says so without counting lines", async () => {
  renderText(async () => passage({ parts: [{ type: "text", line_start: 1, line_end: 1, text: "x".repeat(50) }], truncated: true, total_lines: 1 }));
  expect(await screen.findByText("Showing the start of this text. The rest is too long to show.")).toBeTruthy();
});

test("a symbol with no text of its own says so", async () => {
  const { container } = renderText(async () => passage({ parts: [], total_lines: 0 }));
  expect(await screen.findByText("This symbol has no text of its own.")).toBeTruthy();
  expect(screen.queryByRole("region", { name: "Text" })).toBeNull();
  expect((await axe.run(container)).violations).toEqual([]);
});
