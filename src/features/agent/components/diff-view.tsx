"use client";

import { useQuery } from "convex/react";
import { SquareArrowOutUpRightIcon } from "lucide-react";
import { useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { diffLines, diffStats, splitLines, toRows } from "@/lib/diff";
import { cn } from "@/lib/utils";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";

const LINE_STYLES = {
  add: "bg-ai/10",
  del: "bg-destructive/10",
  context: "",
} as const;

const SIGN = { add: "+", del: "−", context: " " } as const;

/** Rows rendered before "Show all", so a huge new file can't stall the page. */
const ROW_LIMIT = 1500;

/**
 * Unified diff of one changed file: the snapshot taken before the run vs. the
 * file now. Agent-added lines use the tide accent (AI-authored).
 */
export const DiffView = ({
  checkpointId,
  onOpenInEditor,
  bare = false,
}: {
  checkpointId: Id<"checkpoints">;
  onOpenInEditor?: () => void;
  /** Lines only, without the path header (e.g. inline in the chat). */
  bare?: boolean;
}) => {
  const diff = useQuery(api.checkpoints.getDiff, { checkpointId });
  const [showAll, setShowAll] = useState(false);

  const lines = useMemo(
    () =>
      diff ? diffLines(splitLines(diff.before), splitLines(diff.after)) : [],
    [diff],
  );
  const rows = useMemo(() => toRows(lines), [lines]);
  const stats = useMemo(() => diffStats(lines), [lines]);

  if (diff === undefined) {
    return (
      <div className="flex flex-col gap-2 p-3" aria-hidden>
        <Skeleton className="h-3 w-1/2" />
        <Skeleton className="h-3 w-4/5" />
        <Skeleton className="h-3 w-3/5" />
      </div>
    );
  }

  return (
    <section
      aria-label={`Diff of ${diff.path}`}
      className="flex min-h-0 flex-col"
    >
      <header
        hidden={bare}
        className="bg-sidebar sticky top-0 z-10 flex h-9 shrink-0 items-center gap-2 border-b px-3"
      >
        <span
          className="min-w-0 flex-1 truncate font-mono text-xs"
          title={diff.path}
        >
          {diff.path}
        </span>
        <span className="font-mono text-[11px] tabular-nums">
          <span className="text-ai">+{stats.added}</span>{" "}
          <span className="text-destructive">−{stats.removed}</span>
        </span>
        {onOpenInEditor && diff.after !== undefined && (
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={onOpenInEditor}
          >
            <SquareArrowOutUpRightIcon className="size-3.5" />
            Open in Editor
          </Button>
        )}
      </header>

      {diff.truncated && (
        <p className="text-warning border-b px-3 py-1.5 text-xs">
          This file is large; the diff shows only its beginning.
        </p>
      )}

      {rows.length === 0 ? (
        <p className="text-muted-foreground p-3 text-[13px]">
          {diff.before === undefined && diff.after === undefined
            ? "This file no longer exists."
            : "No differences."}
        </p>
      ) : (
        <div
          role="table"
          aria-label="Changed lines"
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
                  className="text-muted-foreground/70 w-10 shrink-0 pr-1 text-right tabular-nums select-none"
                >
                  {row.line.oldNo ?? ""}
                </span>
                <span
                  role="cell"
                  className="text-muted-foreground/70 w-10 shrink-0 pr-1 text-right tabular-nums select-none"
                >
                  {row.line.newNo ?? ""}
                </span>
                <span
                  role="cell"
                  aria-label={
                    row.line.type === "add"
                      ? "added"
                      : row.line.type === "del"
                        ? "removed"
                        : undefined
                  }
                  className={cn(
                    "w-4 shrink-0 text-center select-none",
                    row.line.type === "add" && "text-ai",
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
          {!showAll && rows.length > ROW_LIMIT && (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              className="m-2"
              onClick={() => setShowAll(true)}
            >
              Show {rows.length - ROW_LIMIT} more lines
            </Button>
          )}
        </div>
      )}
    </section>
  );
};
