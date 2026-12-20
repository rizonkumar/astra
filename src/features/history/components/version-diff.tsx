"use client";

import { useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import { diffLines, diffStats, splitLines, toRows } from "@/lib/diff";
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

/** Unified diff from a saved version (`before`) to the file as it is now (`after`). */
export const VersionDiff = ({
  before,
  after,
}: {
  before: string;
  after: string;
}) => {
  const [showAll, setShowAll] = useState(false);
  const lines = useMemo(
    () => diffLines(splitLines(before), splitLines(after)),
    [before, after],
  );
  const rows = useMemo(() => toRows(lines), [lines]);
  const stats = useMemo(() => diffStats(lines), [lines]);

  if (rows.length === 0) {
    return (
      <p className="text-muted-foreground p-3 text-[13px]">
        Same as the current file.
      </p>
    );
  }

  return (
    <div className="flex flex-col">
      <p className="text-muted-foreground px-3 py-1.5 font-mono text-[11px] tabular-nums">
        Since this version: <span className="text-success">+{stats.added}</span>{" "}
        <span className="text-destructive">−{stats.removed}</span>
      </p>
      <div
        role="table"
        aria-label="Changes from this version to the current file"
        className="overflow-x-auto font-mono text-[12px] leading-5"
      >
        {(showAll ? rows : rows.slice(0, ROW_LIMIT)).map((row, index) =>
          row.kind === "gap" ? (
            <div
              key={`gap-${index}`}
              role="row"
              className="text-muted-foreground bg-muted/40 px-3 py-0.5 text-[11px]"
            >
              <span role="cell">
                ⋯ {row.hidden} unchanged {row.hidden === 1 ? "line" : "lines"}
              </span>
            </div>
          ) : (
            <div
              key={index}
              role="row"
              className={cn("flex min-w-max", LINE_STYLES[row.line.type])}
            >
              <span
                role="cell"
                className="text-muted-foreground/70 w-9 shrink-0 pr-1 text-right tabular-nums select-none"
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
                {row.line.text || " "}
              </span>
            </div>
          ),
        )}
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
