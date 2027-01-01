import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import type { Passage, PassagePart, PassageResult } from "@/api/types";

type Gap = Extract<PassagePart, { type: "gap" }>;
export type LoadPassage = (path: string, name: string, line: number) => Promise<PassageResult>;

const UNAVAILABLE: Record<"changed" | "not_indexed" | "withheld", string> = {
  changed: "This file changed since it was indexed. The text will show after the next refresh.",
  withheld: "Values in data and config files are not shown.",
  not_indexed: "This symbol is not in the index.",
};

type Loaded = { key: string; result: PassageResult | "failed" };

/** The selected symbol's text, exactly as on disk (rendering phase 1). The corpus is
 *  untrusted: every line is a text node, never markup. Loading does not move focus. */
export function PassageText({ path, name, line, version, load, onGap }: {
  path: string; name: string; line: number;
  /** The index version: the text reloads when it changes. */
  version: string;
  load: LoadPassage; onGap: (gap: Gap) => void;
}) {
  const key = `${path}\u0000${name}\u0000${line}`;
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    // A selection that moved on must never show this answer.
    let current = true;
    load(path, name, line).then(
      (result) => { if (current) setLoaded({ key, result }); },
      () => { if (current) setLoaded({ key, result: "failed" }); },
    );
    return () => { current = false; };
  }, [key, version, attempt, load]);
  // Another symbol's text is dropped at once; the same symbol's stays until its reload answers.
  const result = loaded?.key === key ? loaded.result : null;
  return (
    <div className="text-sm">
      <h3 id="passage-heading" className="font-semibold">Text</h3>
      {result === null && <p role="status" className="text-muted-foreground">Loading text…</p>}
      {result === "failed" && (
        <div className="flex flex-wrap items-center gap-2">
          <p role="alert" className="text-destructive">The text could not be loaded.</p>
          <Button type="button" variant="outline" size="sm" onClick={() => { setLoaded(null); setAttempt((n) => n + 1); }}>Retry</Button>
        </div>
      )}
      {result !== null && result !== "failed" && ("unavailable" in result
        ? <p className="text-muted-foreground">{UNAVAILABLE[result.unavailable]}</p>
        : <Shown passage={result} onGap={onGap} />)}
    </div>
  );
}

function Shown({ passage, onGap }: { passage: Passage; onGap: (gap: Gap) => void }) {
  if (passage.parts.length === 0) return <p className="text-muted-foreground">This symbol has no text of its own.</p>;
  let shown = 0;
  for (const p of passage.parts) if (p.type === "text") shown += p.line_end - p.line_start + 1;
  return (
    <>
      {/* Scrolls by itself so a long passage does not push the note out of reach; focusable
          so the keyboard can scroll it. Lines wrap: no sideways scrolling at 320 px. */}
      <div role="region" aria-labelledby="passage-heading" tabIndex={0} className="mt-1 max-h-[28rem] overflow-y-auto rounded border py-1 font-mono text-xs">
        {passage.parts.map((part) => part.type === "gap" ? (
          <div key={`gap-${part.line}`} className="px-2 py-1 font-sans">
            <Button type="button" variant="outline" size="sm" className="h-auto whitespace-normal text-left" onClick={() => onGap(part)}>
              Subsection: {part.name}, line {part.line}
            </Button>
          </div>
        ) : (
          <div key={`text-${part.line_start}`} className="grid grid-cols-[auto_minmax(0,1fr)]">
            {part.text.split("\n").map((text, i) => (
              <div key={part.line_start + i} className="contents">
                <span data-line-number aria-hidden="true" className="select-none px-2 text-right tabular-nums text-muted-foreground">{part.line_start + i}</span>
                <span data-line className="min-h-[1lh] whitespace-pre-wrap pr-2 [overflow-wrap:anywhere]">{text.endsWith("\r") ? text.slice(0, -1) : text}</span>
              </div>
            ))}
          </div>
        ))}
      </div>
      {passage.truncated && (
        <p className="mt-1 text-xs text-muted-foreground">
          {shown < passage.total_lines
            ? `Showing the first ${shown.toLocaleString("en-US")} of ${passage.total_lines.toLocaleString("en-US")} lines.`
            : "Showing the start of this text. The rest is too long to show."}
        </p>
      )}
    </>
  );
}
