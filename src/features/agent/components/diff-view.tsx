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
} from "lucide-react";
import {
  Fragment,
  useCallback,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { toast } from "sonner";

import { FilePath } from "@/components/file-path";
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
  lineChanges,
  longestLine,
  toSplitRows,
  type SplitCell,
} from "@/lib/diff-words";
import {
  countHunks,
  EDITED_MESSAGE,
  locateHunks,
  type AgentHunk,
} from "@/lib/review";
import { Spinner } from "@/components/ui/spinner";
import { useShortcuts } from "@/features/keybindings/use-shortcuts";
import { cn } from "@/lib/utils";
import { errorText } from "@/lib/error-text";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { useDiffTokens } from "../hooks/use-diff-tokens";
import { centerInScroller, changeStarts, stepIndex } from "../lib/diff-nav";
import { useRevertToast } from "../hooks/use-revert-toast";
import { placeKey, placeOf, type ReviewComment } from "../lib/review-comments";
import {
  useReviewComments,
  useThreadComments,
} from "../store/use-review-comments";
import { useDiffPreferences } from "../store/use-diff-preferences";
import { HeaderButton, SplitButton, WrapButton } from "./diff-parts";
import { LineText } from "./line-text";
import { CommentEditor, CommentNote } from "./review-comments";
import { ViewedButton } from "./viewed-files";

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

/** Old number, new number, sign, text; side by side: number, sign, text, twice. */
const COLUMNS = { unified: 4, split: 6 } as const;

const SPLIT_HEADINGS = [
  "Old line",
  "Change",
  "Old text",
  "New line",
  "Change",
  "New text",
];

/** Less than this and two columns of code are too narrow to read. */
const MIN_SPLIT_WIDTH = 640;

const SIGN = { add: "+", del: "−", context: " " } as const;

/** Rows rendered before "Show all", so a huge new file can't stall the page. */
const ROW_LIMIT = 1500;

/** The change that was last stepped to. */
const CURRENT_ROW =
  "outline-foreground/50 outline-1 -outline-offset-1 outline-solid";

const STATE_LABEL = { kept: "Kept", undone: "Undone" } as const;

/** A row across the whole panel, however far the lines scroll sideways. */
const FULL_ROW = "sticky left-0 col-span-full w-[100cqw]";

/** Undo / Keep for one hunk under its last line, or what was decided. */
const HunkActions = ({
  hunk,
  total,
  columns,
  busy,
  disabled,
  onAction,
  onComment,
}: {
  hunk: AgentHunk;
  total: number;
  /** Of the table it is in. */
  columns: number;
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
        aria-colspan={columns - 1}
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
type DiffData = Omit<
  FunctionReturnType<typeof api.checkpoints.getDiff>,
  "binary"
> & { binary?: boolean };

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
  /** Whether the reader is done with this file, which folds it. */
  viewed?: { on: boolean; onToggle: () => void };
}

/**
 * Diff of one changed file, in one column or side by side: before the run vs. as the run left it,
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
  viewed,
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
  const changes = useMemo(() => lineChanges(lines), [lines]);
  const tokens = useDiffTokens(diff?.path, diff?.before, diff?.final);
  const wrap = useDiffPreferences((store) => store.wrap);
  const starts = useMemo(() => changeStarts(rows), [rows]);
  /** Which change was last stepped to; -1 before the first step. */
  const [at, setAt] = useState(-1);
  const sectionRef = useRef<HTMLElement | null>(null);
  /** By the diff's own width: the panel it is in can be any part of the window. */
  const [wide, setWide] = useState(false);
  const measure = useCallback((section: HTMLElement | null) => {
    sectionRef.current = section;
    if (!section) return;
    const observer = new ResizeObserver(([entry]) =>
      setWide(entry.contentRect.width >= MIN_SPLIT_WIDTH),
    );
    observer.observe(section);
    return () => {
      sectionRef.current = null;
      observer.disconnect();
    };
  }, []);
  const splitWanted = useDiffPreferences((store) => store.split);
  const split = splitWanted && wide && !bare;
  const columns = split ? COLUMNS.split : COLUMNS.unified;
  const shownRows = useMemo(
    () => (showAll ? rows : rows.slice(0, ROW_LIMIT)),
    [rows, showAll],
  );
  const splitRows = useMemo(
    () => (split ? toSplitRows(shownRows, changes.pairs) : []),
    [split, shownRows, changes],
  );

  /** Without wrapping both sides stay in view and their text scrolls together. */
  const slides = split && !wrap;
  const longest = useMemo(
    () => (slides ? longestLine(shownRows) : 0),
    [slides, shownRows],
  );

  /** A viewed file the reader opened again, to look something up. */
  const [unfolded, setUnfolded] = useState(false);
  // Folding would throw away a comment that is being written.
  const folded = viewed?.on === true && !unfolded && writing === null;
  const toggleViewed = () => {
    setUnfolded(false);
    viewed?.onToggle();
  };
  const change = at < starts.length ? at : -1;

  const stepChange = (direction: 1 | -1) => {
    const next = stepIndex(change, starts.length, direction);
    if (next === null) return;
    setAt(next);
    if (starts[next] >= ROW_LIMIT) setShowAll(true);
    if (folded) setUnfolded(true);
    // Once the row is rendered.
    requestAnimationFrame(() =>
      centerInScroller(
        sectionRef.current?.querySelector(`[data-row="${starts[next]}"]`),
      ),
    );
  };

  useShortcuts(
    [
      { id: "diff.nextChange", run: () => stepChange(1) },
      { id: "diff.previousChange", run: () => stepChange(-1) },
      { id: "diff.nextFile", run: () => fileNav?.onStep(1) },
      { id: "diff.previousFile", run: () => fileNav?.onStep(-1) },
      {
        id: "diff.toggleViewed",
        run: toggleViewed,
        enabled: viewed !== undefined,
      },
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
        <div role="cell" aria-colspan={columns}>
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

  const renderGap = (hidden: number, key: string) => (
    <div
      key={key}
      role="row"
      className={cn(
        "text-muted-foreground bg-muted/40 px-3 py-0.5 text-[11px]",
        FULL_ROW,
      )}
    >
      <span role="cell" aria-colspan={columns}>
        ⋯ {hidden} unchanged {hidden === 1 ? "line" : "lines"}
      </span>
    </div>
  );

  /** Lets the pointer comment on a line, from its line numbers. */
  const renderCommentButton = (line: DiffLine, className: string) =>
    commentsFor && (
      // One per line, so not a tab stop: with the keyboard, "Comment" under
      // each change does the same.
      <button
        type="button"
        tabIndex={-1}
        aria-label={`Comment on line ${placeOf(line).line}`}
        onClick={() => setWriting(placeKey(placeOf(line)))}
        className={cn(
          "absolute inset-y-0 left-0 z-[1] flex items-center pl-0.5",
          className,
        )}
      >
        <span className="bg-primary text-primary-foreground flex size-4 items-center justify-center rounded-[4px] opacity-0 group-hover/line:opacity-100">
          <PlusIcon aria-hidden className="size-3" />
        </span>
      </button>
    );

  const renderNumber = (number: number | undefined, button?: ReactNode) => (
    <span
      role="cell"
      className="text-muted-foreground w-10 shrink-0 pr-1 text-right tabular-nums select-none"
    >
      {/* Lies over the whole gutter: the row is what positions it. */}
      {button}
      {number ?? ""}
    </span>
  );

  /** A line's sign and text, the same in both views. */
  const renderText = (line: DiffLine, { old }: { old: boolean }) => {
    const undone = undoneRows.has(line);
    const text = (
      <LineText
        text={line.text}
        type={line.type}
        marks={undone ? undefined : changes.marks.get(line)}
        tokens={
          undone
            ? undefined
            : old
              ? tokens.before?.[(line.oldNo ?? 0) - 1]
              : tokens.after?.[(line.newNo ?? 0) - 1]
        }
      />
    );
    return (
      <>
        <span
          role="cell"
          aria-label={LINE_LABEL[line.type]}
          className={cn(
            "w-4 shrink-0 text-center select-none",
            !undone && line.type === "add" && "text-diff-add",
            !undone && line.type === "del" && "text-diff-del",
          )}
        >
          {SIGN[line.type]}
        </span>
        <span
          role="cell"
          className={cn(
            wrap
              ? "min-w-0 flex-1 pr-2 [overflow-wrap:anywhere] whitespace-pre-wrap"
              : "pr-4 whitespace-pre",
            slides && "min-w-0 flex-1 overflow-hidden pr-0",
          )}
        >
          {slides ? (
            <span className="inline-block -translate-x-(--diff-scroll,0px)">
              {text}
            </span>
          ) : (
            text
          )}
        </span>
      </>
    );
  };

  const lineStyle = (line: DiffLine) =>
    undoneRows.has(line)
      ? "text-muted-foreground bg-muted/40"
      : LINE_STYLES[line.type];

  /** Undo and Keep of the change that ends with `line`. */
  const renderActions = (line: DiffLine) => {
    const hunk = readOnly ? undefined : hunkEnds.get(line);
    if (!hunk) return null;
    return (
      <HunkActions
        hunk={hunk}
        total={hunks.length}
        columns={columns}
        busy={busy?.index === hunk.id ? busy.action : null}
        disabled={diff?.running === true || busy !== null}
        onAction={(action) => act(hunk, action)}
        onComment={
          commentsFor ? () => setWriting(placeKey(placeOf(line))) : undefined
        }
      />
    );
  };

  /** One half of a row side by side; empty where the other side has no match. */
  const renderHalf = (cell: SplitCell | null, side: "left" | "right") => {
    const className = cn(
      "group/line relative flex min-w-0",
      side === "right" && "border-l",
    );
    if (!cell) {
      return (
        <div className={cn(className, "bg-muted/25")}>
          <span role="cell" aria-colspan={COLUMNS.split / 2} />
        </div>
      );
    }
    const { line } = cell;
    return (
      <div className={cn(className, lineStyle(line))}>
        {renderNumber(
          side === "left" ? line.oldNo : line.newNo,
          renderCommentButton(line, "w-10"),
        )}
        {renderText(line, { old: side === "left" })}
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
      ref={measure}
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
        <FilePath
          path={diff.path}
          folderClassName="text-muted-foreground"
          className="min-w-32 flex-1"
        />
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
        <div className="ml-auto flex flex-wrap items-center justify-end gap-0.5 max-sm:gap-0">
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
          {wide && <SplitButton />}
          <WrapButton />
          {onOpenInEditor && diff.after !== undefined && (
            <HeaderButton label="Open in Editor" onClick={onOpenInEditor}>
              <SquareArrowOutUpRightIcon />
            </HeaderButton>
          )}
          {viewed && <ViewedButton on={viewed.on} onToggle={toggleViewed} />}
        </div>
      </header>

      {viewed?.on && (
        <div className="text-muted-foreground flex min-h-9 items-center gap-2 border-b py-1 pr-2 pl-3 text-[13px]">
          <span className="min-w-0 flex-1">You viewed this file.</span>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            disabled={writing !== null}
            onClick={() => setUnfolded(folded)}
            className="pointer-coarse:h-10"
          >
            {folded ? "Show changes" : "Hide changes"}
          </Button>
        </div>
      )}

      {!folded && diff.truncated && (
        <p className="text-warning border-b px-3 py-1.5 text-xs">
          This file is large; the diff shows only its beginning.
        </p>
      )}

      {folded ? null : rows.length === 0 ? (
        <p className="text-muted-foreground p-3 text-[13px]">
          {diff.binary
            ? "This is an image or another file without text. Open it in the editor to see it."
            : diff.before === undefined && diff.final === undefined
              ? "This file no longer exists."
              : "The agent left this file as it found it."}
        </p>
      ) : (
        <>
          <div
            role="table"
            aria-label="Changed lines"
            onScroll={({ currentTarget }) =>
              currentTarget.style.setProperty(
                "--diff-scroll",
                `${currentTarget.scrollLeft}px`,
              )
            }
            className="[container-type:inline-size] overflow-x-auto font-mono text-[12px] leading-5"
          >
            {split ? (
              <>
                <div role="rowgroup" className="sr-only">
                  <div role="row">
                    {SPLIT_HEADINGS.map((heading, index) => (
                      <span key={index} role="columnheader">
                        {heading}
                      </span>
                    ))}
                  </div>
                </div>
                <div
                  role="rowgroup"
                  className="min-w-full"
                  // One side, and what the other shows of the longest line.
                  style={
                    slides
                      ? { width: `calc(50cqw + 5rem + ${longest}ch)` }
                      : undefined
                  }
                >
                  {splitRows.map((row, index) => {
                    if (row.kind === "gap") {
                      return renderGap(row.hidden, `gap-${index}`);
                    }
                    const { left, right, start, end } = row;
                    return (
                      <Fragment key={index}>
                        <div
                          role="row"
                          data-row={start}
                          className={cn(
                            "sticky left-0 grid w-[100cqw] grid-cols-2",
                            start !== undefined &&
                              start === starts[change] &&
                              CURRENT_ROW,
                          )}
                        >
                          {renderHalf(left, "left")}
                          {renderHalf(right, "right")}
                        </div>
                        {left && left !== right && renderComment(left.line)}
                        {right && renderComment(right.line)}
                        {end && renderActions(end)}
                      </Fragment>
                    );
                  })}
                </div>
              </>
            ) : (
              <div role="rowgroup" className={cn(!wrap && "w-max min-w-full")}>
                {shownRows.map((row, index) => {
                  if (row.kind === "gap") {
                    return renderGap(row.hidden, `gap-${index}`);
                  }
                  const { line } = row;
                  return (
                    <Fragment key={index}>
                      <div
                        role="row"
                        data-row={index}
                        className={cn(
                          "group/line relative flex",
                          index === starts[change] && CURRENT_ROW,
                          lineStyle(line),
                        )}
                      >
                        {renderNumber(
                          line.oldNo,
                          renderCommentButton(line, "w-20"),
                        )}
                        {renderNumber(line.newNo)}
                        {renderText(line, { old: line.type === "del" })}
                      </div>
                      {renderComment(line)}
                      {renderActions(line)}
                    </Fragment>
                  );
                })}
              </div>
            )}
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
