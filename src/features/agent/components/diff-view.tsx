"use client";

import { useMutation, useQuery } from "convex/react";
import {
  CheckIcon,
  LoaderCircleIcon,
  SquareArrowOutUpRightIcon,
  Undo2Icon,
} from "lucide-react";
import { Fragment, useMemo, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  diffLines,
  diffStats,
  splitLines,
  toHunks,
  toRows,
  type DiffHunk,
  type DiffLine,
} from "@/lib/diff";
import { cn } from "@/lib/utils";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";

const LINE_STYLES = {
  add: "bg-diff-add/10",
  del: "bg-diff-del/10",
  context: "",
} as const;

const SIGN = { add: "+", del: "−", context: " " } as const;

/** Rows rendered before "Show all", so a huge new file can't stall the page. */
const ROW_LIMIT = 1500;

const errorText = (error: unknown) =>
  error instanceof Error ? error.message : "Something went wrong.";

/** Undo / Keep for one hunk, under its last line. */
const HunkActions = ({
  hunk,
  total,
  busy,
  disabled,
  onAction,
}: {
  hunk: DiffHunk;
  total: number;
  busy: "keep" | "undo" | null;
  disabled: boolean;
  onAction: (action: "keep" | "undo") => void;
}) => (
  <div
    role="row"
    className="bg-background/60 flex items-center gap-1 border-y px-2 py-1 font-sans"
  >
    <span
      role="cell"
      className="text-faint-foreground min-w-0 flex-1 truncate text-[11px] tabular-nums"
    >
      Change {hunk.index + 1} of {total}
    </span>
    <span role="cell" className="flex shrink-0 items-center gap-1">
      <Button
        type="button"
        variant="ghost"
        size="xs"
        disabled={disabled}
        aria-label={`Undo change ${hunk.index + 1}`}
        onClick={() => onAction("undo")}
        className="pointer-coarse:h-10"
      >
        {busy === "undo" ? (
          <LoaderCircleIcon className="size-3.5 animate-spin" />
        ) : (
          <Undo2Icon className="size-3.5" />
        )}
        Undo
      </Button>
      <Button
        type="button"
        variant="secondary"
        size="xs"
        disabled={disabled}
        aria-label={`Keep change ${hunk.index + 1}`}
        onClick={() => onAction("keep")}
        className="pointer-coarse:h-10"
      >
        {busy === "keep" ? (
          <LoaderCircleIcon className="size-3.5 animate-spin" />
        ) : (
          <CheckIcon className="size-3.5" />
        )}
        Keep
      </Button>
    </span>
  </div>
);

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
  const keepHunk = useMutation(api.checkpoints.keepHunk);
  const undoHunk = useMutation(api.checkpoints.undoHunk);
  const [showAll, setShowAll] = useState(false);
  const [busy, setBusy] = useState<{
    index: number;
    action: "keep" | "undo";
  } | null>(null);

  // Pending files show what is left to review (from the reviewed content);
  // reviewed ones show the whole change the run made.
  const reviewing =
    diff?.status === "pending" && diff.after !== undefined && !diff.truncated;
  const lines = useMemo(
    () =>
      diff
        ? diffLines(
            splitLines(reviewing ? diff.base : diff.before),
            splitLines(diff.after),
          )
        : [],
    [diff, reviewing],
  );
  const rows = useMemo(() => toRows(lines), [lines]);
  const stats = useMemo(() => diffStats(lines), [lines]);
  const hunks = useMemo(
    () => (reviewing ? toHunks(lines) : []),
    [lines, reviewing],
  );
  /** The hunk whose last line each row is, for placing its actions. */
  const hunkEnds = useMemo(() => {
    const ends = new Map<DiffLine, DiffHunk>();
    for (const hunk of hunks) ends.set(lines[hunk.lastRow], hunk);
    return ends;
  }, [hunks, lines]);

  const act = (hunk: DiffHunk, action: "keep" | "undo") => {
    setBusy({ index: hunk.index, action });
    const args = {
      checkpointId,
      oldStart: hunk.oldStart,
      oldLines: hunk.oldLines,
      newStart: hunk.newStart,
      newLines: hunk.newLines,
    };
    (action === "keep" ? keepHunk(args) : undoHunk(args))
      .catch((error: unknown) => toast.error(errorText(error)))
      .finally(() => setBusy(null));
  };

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
        {reviewing && (diff.kept > 0 || diff.undone > 0) && (
          <span className="text-faint-foreground shrink-0 text-[11px] tabular-nums max-sm:hidden">
            {[
              diff.kept > 0 && `${diff.kept} kept`,
              diff.undone > 0 && `${diff.undone} undone`,
            ]
              .filter(Boolean)
              .join(" · ")}
          </span>
        )}
        <span className="font-mono text-[11px] tabular-nums">
          <span className="text-diff-add">+{stats.added}</span>{" "}
          <span className="text-diff-del">−{stats.removed}</span>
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
            : reviewing
              ? "Every change in this file has been reviewed."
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
              <Fragment key={index}>
                <div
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
                      row.line.type === "add" && "text-diff-add",
                      row.line.type === "del" && "text-diff-del",
                    )}
                  >
                    {SIGN[row.line.type]}
                  </span>
                  <span role="cell" className="pr-4 whitespace-pre">
                    {row.line.text || " "}
                  </span>
                </div>
                {hunkEnds.has(row.line) && (
                  <HunkActions
                    hunk={hunkEnds.get(row.line)!}
                    total={hunks.length}
                    busy={
                      busy?.index === hunkEnds.get(row.line)!.index
                        ? busy.action
                        : null
                    }
                    disabled={diff.running || busy !== null}
                    onAction={(action) => act(hunkEnds.get(row.line)!, action)}
                  />
                )}
              </Fragment>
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
