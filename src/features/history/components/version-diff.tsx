"use client";

import { useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import { LineText } from "@/features/agent/components/line-text";
import { diffLines, diffStats, splitLines, toRows } from "@/lib/diff";
import { lineChanges } from "@/lib/diff-words";
import { cn } from "@/lib/utils";

const LINE_STYLES = {
  add: "bg-success/10",
  del: "bg-destructive/10",
  context: "",
} as const;

const SIGN = { add: "+", del: "−", context: " " } as const;
const SIGN_LABEL = {
  add: "added",
  del: "removed",
  context: undefined,
} as const;

/** Rows rendered before "Show more", so a huge diff can't stall the panel. */
const ROW_LIMIT = 800;

/** Past this many lines in either text the diff isn't computed at all. */
const MAX_DIFF_LINES = 20_000;

const SINCE_VERSION = {
  summary: "Since this version:",
  table: "Changes from this version to the current file",
  same: "Same as the current file.",
};

/** Unified diff from a saved version (`before`) to the file as it is now (`after`). */
export const VersionDiff = ({
  before,
  after,
  words = SINCE_VERSION,
}: {
  before: string;
  after: string;
  /** What is compared, when it isn't a saved version. */
  words?: typeof SINCE_VERSION;
}) => {
  const [showAll, setShowAll] = useState(false);
  const lines = useMemo(() => {
    const oldLines = splitLines(before);
    const newLines = splitLines(after);
    if (oldLines.length > MAX_DIFF_LINES || newLines.length > MAX_DIFF_LINES) {
      return null;
    }
    return diffLines(oldLines, newLines);
  }, [before, after]);
  const rows = useMemo(() => (lines ? toRows(lines) : []), [lines]);
  const changes = useMemo(() => lineChanges(lines ?? []), [lines]);
  const stats = useMemo(
    () => (lines ? diffStats(lines) : { added: 0, removed: 0 }),
    [lines],
  );

  if (!lines) {
    return (
      <p className="text-muted-foreground p-3 text-[13px]">
        Too large to compare here.
      </p>
    );
  }

  if (rows.length === 0) {
    return (
      <p className="text-muted-foreground p-3 text-[13px]">{words.same}</p>
    );
  }

  return (
    <div className="flex flex-col">
      <p className="text-muted-foreground px-3 py-1.5 font-mono text-[11px] tabular-nums">
        {words.summary} <span className="text-success">+{stats.added}</span>{" "}
        <span className="text-destructive">−{stats.removed}</span>
      </p>
      <div
        role="table"
        aria-label={words.table}
        // Long lines scroll sideways, also with the arrow keys.
        tabIndex={0}
        className="focus-visible:outline-ring overflow-x-auto font-mono text-[12px] leading-5 focus-visible:outline-2 focus-visible:-outline-offset-2"
      >
        <div role="rowgroup" className="sr-only">
          <div role="row">
            <span role="columnheader">Line</span>
            <span role="columnheader">Change</span>
            <span role="columnheader">Text</span>
          </div>
        </div>
        <div role="rowgroup">
          {(showAll ? rows : rows.slice(0, ROW_LIMIT)).map((row, index) =>
            row.kind === "gap" ? (
              <div
                key={`gap-${index}`}
                role="row"
                className="text-muted-foreground bg-muted/40 px-3 py-0.5 text-[11px]"
              >
                <span role="cell" aria-colspan={3}>
                  ⋯ {row.hidden} unchanged {row.hidden === 1 ? "line" : "lines"}
                </span>
              </div>
            ) : (
              <div
                key={`${row.line.type}-${row.line.oldNo ?? ""}-${row.line.newNo ?? ""}`}
                role="row"
                className={cn("flex min-w-max", LINE_STYLES[row.line.type])}
              >
                <span
                  role="cell"
                  className="text-muted-foreground w-9 shrink-0 pr-1 text-right tabular-nums select-none"
                >
                  {row.line.newNo ?? row.line.oldNo ?? ""}
                </span>
                <span
                  role="cell"
                  aria-label={SIGN_LABEL[row.line.type]}
                  className={cn(
                    "w-4 shrink-0 text-center select-none",
                    row.line.type === "add" && "text-success",
                    row.line.type === "del" && "text-destructive",
                  )}
                >
                  {SIGN[row.line.type]}
                </span>
                <span role="cell" className="pr-4 whitespace-pre">
                  <LineText
                    text={row.line.text}
                    type={row.line.type}
                    marks={changes.marks.get(row.line)}
                  />
                </span>
              </div>
            ),
          )}
        </div>
      </div>
      {!showAll && rows.length > ROW_LIMIT ? (
        <Button
          type="button"
          variant="ghost"
          size="xs"
          className="m-2 self-start"
          onClick={() => setShowAll(true)}
        >
          Show {rows.length - ROW_LIMIT} more lines
        </Button>
      ) : null}
    </div>
  );
};
