"use client";

import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import {
  CheckIcon,
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ChevronUpIcon,
  MessageSquarePlusIcon,
  PlusIcon,
  SquareArrowOutUpRightIcon,
  Undo2Icon,
  WrapTextIcon,
} from "lucide-react";
import { Fragment, useMemo, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";

import type { HighlightedLine } from "@/components/ai-elements/code/highlight";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  diffLines,
  diffStats,
  splitLines,
  toHunks,
  toRows,
  type DiffLine,
} from "@/lib/diff";
import {
  countHunks,
  EDITED_MESSAGE,
  locateHunks,
  type AgentHunk,
} from "@/lib/review";
import { Spinner } from "@/components/ui/spinner";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useShortcuts } from "@/features/keybindings/use-shortcuts";
import { CommandKbd } from "@/features/workbench/components/keybinding-kbd";
import { cn } from "@/lib/utils";
import { errorText } from "@/lib/error-text";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { useDiffTokens } from "../hooks/use-diff-tokens";
import { changeStarts, stepIndex } from "../lib/diff-nav";
import { useRevertToast } from "../hooks/use-revert-toast";
import { placeKey, placeOf, type ReviewComment } from "../lib/review-comments";
import {
  useReviewComments,
  useThreadComments,
} from "../store/use-review-comments";
import { useDiffPreferences } from "../store/use-diff-preferences";
import { CommentEditor, CommentNote } from "./review-comments";

const LINE_STYLES = {
  add: "bg-diff-add/10",
  del: "bg-diff-del/10",
  context: "",
} as const;

/** Screen-reader names for the changed lines; context lines have none. */
const LINE_LABEL = {
  add: "added",
  del: "removed",
  context: undefined,
} as const;

/** Columns of the diff table: old number, new number, sign, text. */
const DIFF_COLUMNS = 4;

const SIGN = { add: "+", del: "−", context: " " } as const;

/** Rows rendered before "Show all", so a huge new file can't stall the page. */
const ROW_LIMIT = 1500;

const STATE_LABEL = { kept: "Kept", undone: "Undone" } as const;

/** A row across the whole panel, however far the lines scroll sideways. */
const FULL_ROW = "sticky left-0 w-[100cqw]";

const LineText = ({
  text,
  tokens,
}: {
  text: string;
  tokens: HighlightedLine | undefined;
}) =>
  tokens?.length
    ? tokens.map(([part, className], index) => (
        <span key={index} className={className ?? undefined}>
          {part}
        </span>
      ))
    : text || " ";

const HeaderButton = ({
  label,
  command,
  onClick,
  disabled,
  pressed,
  children,
}: {
  label: string;
  /** A keybinding command whose current keys show in the tooltip. */
  command?: string;
  onClick: () => void;
  disabled?: boolean;
  pressed?: boolean;
  children: ReactNode;
}) => (
  <Tooltip>
    <TooltipTrigger asChild>
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        aria-label={label}
        aria-pressed={pressed}
        disabled={disabled}
        onClick={onClick}
        className={cn(
          "text-muted-foreground size-6 pointer-coarse:size-10 [&_svg]:size-3.5",
          pressed && "bg-muted text-foreground",
        )}
      >
        {children}
      </Button>
    </TooltipTrigger>
    <TooltipContent className="flex items-center gap-2">
      {label}
      {command && <CommandKbd id={command} />}
    </TooltipContent>
  </Tooltip>
);

/** Undo / Keep for one hunk under its last line, or what was decided. */
const HunkActions = ({
  hunk,
  total,
  busy,
  disabled,
  onAction,
  onComment,
}: {
  hunk: AgentHunk;
  total: number;
  busy: "keep" | "undo" | null;
  disabled: boolean;
  onAction: (action: "keep" | "undo") => void;
  /** Comments on the change's last line; the way in for the keyboard. */
  onComment?: () => void;
}) => {
  const edited = hunk.state === "edited";
  return (
    <div
      role="row"
      className={cn(
        "bg-background flex items-center gap-1 border-y px-2 py-1 font-sans",
        FULL_ROW,
      )}
    >
      <span
        role="cell"
        aria-colspan={DIFF_COLUMNS - 1}
        className="text-faint-foreground min-w-0 flex-1 truncate text-[11px] tabular-nums"
        title={edited ? EDITED_MESSAGE : undefined}
      >
        Change {hunk.id + 1} of {total}
        {edited && " · you edited these lines"}
      </span>
      {onComment && (
        <span role="cell" className="flex shrink-0 items-center">
          <Button
            type="button"
            variant="ghost"
            size="xs"
            aria-label={`Comment on change ${hunk.id + 1}`}
            onClick={onComment}
            className="pointer-coarse:h-10"
          >
            <MessageSquarePlusIcon className="size-3.5" />
            Comment
          </Button>
        </span>
      )}
      {hunk.state === "kept" || hunk.state === "undone" ? (
        <span
          role="cell"
          className="text-muted-foreground flex h-6 shrink-0 items-center gap-1 px-2 text-[11.5px]"
        >
          {hunk.state === "kept" ? (
            <CheckIcon className="size-3.5" aria-hidden />
          ) : (
            <Undo2Icon className="size-3.5" aria-hidden />
          )}
          {STATE_LABEL[hunk.state]}
        </span>
      ) : (
        <span role="cell" className="flex shrink-0 items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            size="xs"
            disabled={disabled || edited}
            title={edited ? EDITED_MESSAGE : undefined}
            aria-label={`Undo change ${hunk.id + 1}`}
            onClick={() => onAction("undo")}
            className="pointer-coarse:h-10"
          >
            {busy === "undo" ? (
              <Spinner className="size-3.5" />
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
            aria-label={`Keep change ${hunk.id + 1}`}
            onClick={() => onAction("keep")}
            className="pointer-coarse:h-10"
          >
            {busy === "keep" ? (
              <Spinner className="size-3.5" />
            ) : (
              <CheckIcon className="size-3.5" />
            )}
            Keep
          </Button>
        </span>
      )}
    </div>
  );
};

/** A file's review data, from a run's checkpoint or a branch's diff. */
type DiffData = FunctionReturnType<typeof api.checkpoints.getDiff>;

interface DiffViewProps {
  onOpenInEditor?: () => void;
  /** Lines only, without the path header (e.g. inline in the chat). */
  bare?: boolean;
  /** Only for reading: no Undo / Keep under each change. */
  readOnly?: boolean;
  /** Lets the user comment on lines, for the agent of this thread. */
  commentsFor?: Id<"conversations"> | null;
  /** The one diff on screen that the change shortcuts step through. */
  keyboard?: boolean;
  /** Previous / next changed file in the list around this diff. */
  fileNav?: {
    index: number;
    count: number;
    onStep: (direction: 1 | -1) => void;
  };
}

/**
 * Unified diff of one changed file: before the run vs. as the run left it,
 * so edits made since are not shown as the agent's. While the file is being
 * reviewed each change carries Undo / Keep, or what was decided.
 */
export const DiffView = ({
  checkpointId,
  ...props
}: DiffViewProps & { checkpointId: Id<"checkpoints"> }) => {
  const diff = useQuery(api.checkpoints.getDiff, { checkpointId });
  const keepHunk = useMutation(api.checkpoints.keepHunk);
  const undoHunk = useMutation(api.checkpoints.undoHunk);
  const showReverted = useRevertToast();
  return (
    <DiffContent
      {...props}
      diff={diff}
      onHunk={(hunkId, action) =>
        action === "keep"
          ? keepHunk({ checkpointId, hunkId })
          : undoHunk({ checkpointId, hunkId }).then((result) =>
              showReverted(result, "Change undone"),
            )
      }
    />
  );
};

/**
 * A branch file's diff against main, with the same per-change Undo / Keep:
 * Undo puts main's lines back on the branch.
 */
export const BranchDiffView = ({
  branchId,
  path,
  ...props
}: DiffViewProps & { branchId: Id<"branches">; path: string }) => {
  const diff = useQuery(api.branches.fileDiff, { branchId, path });
  const keepHunk = useMutation(api.branches.keepHunk);
  const undoHunk = useMutation(api.branches.undoHunk);
  const showReverted = useRevertToast();
  if (diff === null) {
    return (
      <p className="text-muted-foreground p-3 text-[13px]">
        This file no longer differs from main.
      </p>
    );
  }
  return (
    <DiffContent
      {...props}
      diff={diff}
      onHunk={(hunkId, action) =>
        action === "keep"
          ? keepHunk({ branchId, path, hunkId })
          : undoHunk({ branchId, path, hunkId }).then((result) =>
              showReverted(result, "Change undone"),
            )
      }
    />
  );
};

const DiffContent = ({
  diff,
  onHunk,
  onOpenInEditor,
  bare = false,
  readOnly = false,
  commentsFor = null,
  keyboard = false,
  fileNav,
}: DiffViewProps & {
  diff: DiffData | undefined;
  onHunk: (hunkId: number, action: "keep" | "undo") => Promise<unknown>;
}) => {
  const [showAll, setShowAll] = useState(false);
  const [busy, setBusy] = useState<{
    index: number;
    action: "keep" | "undo";
  } | null>(null);
  /** The line whose comment is being written, by `placeKey`. */
  const [writing, setWriting] = useState<string | null>(null);
  const threadComments = useThreadComments(commentsFor);
  const { save: saveComment, remove: removeComment } =
    useReviewComments.getState();
  const path = diff?.path;
  const comments = useMemo(
    () =>
      new Map(
        threadComments
          .filter((comment) => comment.path === path)
          .map((comment) => [placeKey(comment), comment]),
      ),
    [threadComments, path],
  );

  const lines = useMemo(
    () =>
      diff ? diffLines(splitLines(diff.before), splitLines(diff.final)) : [],
    [diff],
  );
  const rows = useMemo(() => toRows(lines), [lines]);
  const stats = useMemo(() => diffStats(lines), [lines]);
  const tokens = useDiffTokens(diff?.path, diff?.before, diff?.final);
  const wrap = useDiffPreferences((store) => store.wrap);
  const setWrap = useDiffPreferences((store) => store.setWrap);
  const starts = useMemo(() => changeStarts(rows), [rows]);
  /** Which change was last stepped to; -1 before the first step. */
  const [at, setAt] = useState(-1);
  const sectionRef = useRef<HTMLElement>(null);
  const change = at < starts.length ? at : -1;

  const stepChange = (direction: 1 | -1) => {
    const next = stepIndex(change, starts.length, direction);
    if (next === null) return;
    setAt(next);
    if (starts[next] >= ROW_LIMIT) setShowAll(true);
    // Once the row is rendered.
    requestAnimationFrame(() =>
      sectionRef.current
        ?.querySelector(`[data-row="${starts[next]}"]`)
        ?.scrollIntoView({ block: "center", inline: "nearest" }),
    );
  };

  useShortcuts(
    [
      { id: "diff.nextChange", run: () => stepChange(1) },
      { id: "diff.previousChange", run: () => stepChange(-1) },
      { id: "diff.nextFile", run: () => fileNav?.onStep(1) },
      { id: "diff.previousFile", run: () => fileNav?.onStep(-1) },
    ],
    { enabled: keyboard },
  );
  // The run's hunks placed in the file now, while it is being reviewed.
  const reviewing =
    diff?.status === "pending" &&
    diff.final !== undefined &&
    diff.after !== undefined &&
    !diff.truncated;
  const runHunks = useMemo(() => toHunks(lines), [lines]);
  const hunks = useMemo((): AgentHunk[] => {
    if (!diff || diff.truncated) return [];
    if (reviewing) {
      return locateHunks(
        runHunks,
        diff.final ?? "",
        diff.after ?? "",
        diff.keptIds ?? [],
      );
    }
    if (diff.status === "pending" || diff.final === undefined) return [];
    // Closed: kept is what was recorded; the rest was undone. Reviews closed
    // before kept hunks were recorded went one way for the whole file.
    return runHunks.map((hunk) => ({
      id: hunk.index,
      before: hunk.oldLines,
      after: hunk.newLines,
      at: hunk.newStart,
      current: hunk.newLines,
      state: (
        diff.keptIds
          ? diff.keptIds.includes(hunk.index)
          : diff.status === "accepted"
      )
        ? "kept"
        : "undone",
    }));
  }, [diff, reviewing, runHunks]);
  /** The hunk whose last line each row is, for placing its actions. */
  const hunkEnds = useMemo(() => {
    const ends = new Map<DiffLine, AgentHunk>();
    hunks.forEach((hunk, index) =>
      ends.set(lines[runHunks[index].lastRow], hunk),
    );
    return ends;
  }, [hunks, runHunks, lines]);
  /** Rows of undone hunks, shown muted. */
  const undoneRows = useMemo(() => {
    const rows = new Set<DiffLine>();
    hunks.forEach((hunk, index) => {
      if (hunk.state !== "undone") return;
      const { firstRow, lastRow } = runHunks[index];
      for (let row = firstRow; row <= lastRow; row++) rows.add(lines[row]);
    });
    return rows;
  }, [hunks, runHunks, lines]);
  const counts = reviewing
    ? countHunks(hunks)
    : { pending: 0, kept: diff?.kept ?? 0, undone: diff?.undone ?? 0 };

  const act = (hunk: AgentHunk, action: "keep" | "undo") => {
    setBusy({ index: hunk.id, action });
    onHunk(hunk.id, action)
      .catch((error: unknown) => toast.error(errorText(error)))
      .finally(() => setBusy(null));
  };

  /** The comment on a line, or the box to write it. */
  const renderComment = (line: DiffLine) => {
    if (!commentsFor || !diff) return null;
    const place = placeOf(line);
    const key = placeKey(place);
    const found = comments.get(key);
    // The file changed since: this is no longer the line it was left on.
    const comment: ReviewComment | undefined =
      found?.code === line.text ? found : undefined;
    if (writing !== key && !comment) return null;
    return (
      <div
        role="row"
        className={cn("bg-background border-y font-sans", FULL_ROW)}
      >
        <div role="cell" aria-colspan={DIFF_COLUMNS}>
          {writing === key ? (
            <CommentEditor
              initial={comment?.text}
              line={place.line}
              onCancel={() => setWriting(null)}
              onSave={(text) => {
                saveComment(commentsFor, {
                  id: comment?.id,
                  path: diff.path,
                  ...place,
                  code: line.text,
                  text,
                });
                setWriting(null);
              }}
            />
          ) : (
            comment && (
              <CommentNote
                comment={comment}
                onEdit={() => setWriting(key)}
                onRemove={() => removeComment(commentsFor, comment.id)}
              />
            )
          )}
        </div>
      </div>
    );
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
      ref={sectionRef}
      aria-label={`Diff of ${diff.path}`}
      className="flex min-h-0 min-w-0 flex-col"
    >
      <header
        hidden={bare}
        className={cn(
          "bg-sidebar sticky top-0 z-10 flex min-h-9 shrink-0 flex-wrap items-center gap-x-2 border-b px-3 py-0.5",
          bare && "hidden",
        )}
      >
        <span
          className="min-w-32 flex-1 truncate font-mono text-xs"
          title={diff.path}
        >
          {diff.path}
        </span>
        {(counts.kept > 0 || counts.undone > 0) && (
          <span className="text-faint-foreground shrink-0 text-[11px] tabular-nums max-sm:hidden">
            {[
              counts.kept > 0 && `${counts.kept} kept`,
              counts.undone > 0 && `${counts.undone} undone`,
            ]
              .filter(Boolean)
              .join(" · ")}
          </span>
        )}
        <span className="font-mono text-[11px] tabular-nums">
          <span className="text-diff-add">+{stats.added}</span>{" "}
          <span className="text-diff-del">−{stats.removed}</span>
        </span>
        <div className="ml-auto flex items-center gap-0.5">
          {starts.length > 0 && (
            <>
              <HeaderButton
                label="Previous change"
                command={keyboard ? "diff.previousChange" : undefined}
                onClick={() => stepChange(-1)}
              >
                <ChevronUpIcon />
              </HeaderButton>
              <span
                aria-live="polite"
                className="text-faint-foreground min-w-7 text-center font-mono text-[11px] tabular-nums"
              >
                <span aria-hidden>
                  {change + 1 || "–"}/{starts.length}
                </span>
                <span className="sr-only">
                  {change < 0
                    ? `${starts.length} changes`
                    : `Change ${change + 1} of ${starts.length}`}
                </span>
              </span>
              <HeaderButton
                label="Next change"
                command={keyboard ? "diff.nextChange" : undefined}
                onClick={() => stepChange(1)}
              >
                <ChevronDownIcon />
              </HeaderButton>
            </>
          )}
          {fileNav && fileNav.count > 1 && (
            <>
              <span aria-hidden className="bg-border mx-0.5 h-4 w-px" />
              <HeaderButton
                label={`Previous file (${fileNav.index + 1} of ${fileNav.count})`}
                command="diff.previousFile"
                onClick={() => fileNav.onStep(-1)}
              >
                <ChevronLeftIcon />
              </HeaderButton>
              <HeaderButton
                label={`Next file (${fileNav.index + 1} of ${fileNav.count})`}
                command="diff.nextFile"
                onClick={() => fileNav.onStep(1)}
              >
                <ChevronRightIcon />
              </HeaderButton>
            </>
          )}
          <span aria-hidden className="bg-border mx-0.5 h-4 w-px" />
          <HeaderButton
            label="Wrap long lines"
            pressed={wrap}
            onClick={() => setWrap(!wrap)}
          >
            <WrapTextIcon />
          </HeaderButton>
          {onOpenInEditor && diff.after !== undefined && (
            <HeaderButton label="Open in Editor" onClick={onOpenInEditor}>
              <SquareArrowOutUpRightIcon />
            </HeaderButton>
          )}
        </div>
      </header>

      {diff.truncated && (
        <p className="text-warning border-b px-3 py-1.5 text-xs">
          This file is large; the diff shows only its beginning.
        </p>
      )}

      {rows.length === 0 ? (
        <p className="text-muted-foreground p-3 text-[13px]">
          {diff.before === undefined && diff.final === undefined
            ? "This file no longer exists."
            : "The agent left this file as it found it."}
        </p>
      ) : (
        <>
          <div
            role="table"
            aria-label="Changed lines"
            className="[container-type:inline-size] overflow-x-auto font-mono text-[12px] leading-5"
          >
            <div role="rowgroup" className={cn(!wrap && "w-max min-w-full")}>
              {(showAll ? rows : rows.slice(0, ROW_LIMIT)).map((row, index) => {
                if (row.kind === "gap") {
                  return (
                    <div
                      key={`gap-${index}`}
                      role="row"
                      className={cn(
                        "text-muted-foreground bg-muted/40 px-3 py-0.5 text-[11px]",
                        FULL_ROW,
                      )}
                    >
                      <span role="cell" aria-colspan={DIFF_COLUMNS}>
                        ⋯ {row.hidden} unchanged{" "}
                        {row.hidden === 1 ? "line" : "lines"}
                      </span>
                    </div>
                  );
                }
                const endHunk = readOnly ? undefined : hunkEnds.get(row.line);
                return (
                  <Fragment key={index}>
                    <div
                      role="row"
                      data-row={index}
                      className={cn(
                        "group/line relative flex",
                        index === starts[change] &&
                          "outline-foreground/50 outline-1 -outline-offset-1 outline-solid",
                        undoneRows.has(row.line)
                          ? "text-muted-foreground bg-muted/40"
                          : LINE_STYLES[row.line.type],
                      )}
                    >
                      {commentsFor && (
                        // One per line, so not a tab stop: with the keyboard,
                        // "Comment" under each change does the same.
                        <button
                          type="button"
                          tabIndex={-1}
                          aria-label={`Comment on line ${placeOf(row.line).line}`}
                          onClick={() =>
                            setWriting(placeKey(placeOf(row.line)))
                          }
                          className="absolute inset-y-0 left-0 z-[1] flex w-20 items-center pl-0.5"
                        >
                          <span className="bg-primary text-primary-foreground flex size-4 items-center justify-center rounded-[4px] opacity-0 group-hover/line:opacity-100">
                            <PlusIcon aria-hidden className="size-3" />
                          </span>
                        </button>
                      )}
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
                        aria-label={LINE_LABEL[row.line.type]}
                        className={cn(
                          "w-4 shrink-0 text-center select-none",
                          !undoneRows.has(row.line) &&
                            row.line.type === "add" &&
                            "text-diff-add",
                          !undoneRows.has(row.line) &&
                            row.line.type === "del" &&
                            "text-diff-del",
                        )}
                      >
                        {SIGN[row.line.type]}
                      </span>
                      <span
                        role="cell"
                        className={
                          wrap
                            ? "min-w-0 flex-1 pr-2 [overflow-wrap:anywhere] whitespace-pre-wrap"
                            : "pr-4 whitespace-pre"
                        }
                      >
                        <LineText
                          text={row.line.text}
                          tokens={
                            undoneRows.has(row.line)
                              ? undefined
                              : row.line.type === "del"
                                ? tokens.before?.[(row.line.oldNo ?? 0) - 1]
                                : tokens.after?.[(row.line.newNo ?? 0) - 1]
                          }
                        />
                      </span>
                    </div>
                    {renderComment(row.line)}
                    {endHunk && (
                      <HunkActions
                        hunk={endHunk}
                        total={hunks.length}
                        busy={busy?.index === endHunk.id ? busy.action : null}
                        disabled={diff.running || busy !== null}
                        onAction={(action) => act(endHunk, action)}
                        onComment={
                          commentsFor
                            ? () => setWriting(placeKey(placeOf(row.line)))
                            : undefined
                        }
                      />
                    )}
                  </Fragment>
                );
              })}
            </div>
          </div>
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
        </>
      )}
    </section>
  );
};
