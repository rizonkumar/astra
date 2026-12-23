"use client";

import { useQuery } from "convex/react";

import {
  CheckIcon,
  CircleAlertIcon,
  CircleHelpIcon,
  CircleMinusIcon,
  CirclePauseIcon,
} from "lucide-react";

import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import {
  STATE_LABEL,
  useLiveThread,
  type ThreadState,
} from "../lib/thread-state";

/** "+13 −1" for the files a thread's latest run changed (diff colours). */
export const DiffStat = ({
  conversationId,
  className,
}: {
  conversationId: Id<"conversations">;
  className?: string;
}) => {
  const stat = useQuery(api.threadBoard.runStat, { conversationId });
  if (!stat || (stat.added === 0 && stat.removed === 0)) return null;
  return (
    <span
      className={cn("shrink-0 font-mono text-[11px] tabular-nums", className)}
      role="img"
      aria-label={`${stat.added} lines added, ${stat.removed} removed`}
    >
      <span className="text-diff-add">+{stat.added}</span>{" "}
      <span className="text-diff-del">−{stat.removed}</span>
    </span>
  );
};

/** Screen-reader names for a glyph; "Working" has no ellipsis, unlike the text line. */
const GLYPH_LABEL: Record<ThreadState, string> = {
  ...STATE_LABEL,
  working: "Working",
};

/** The icon for a state; a filled dot while a result waits to be read. */
const glyphFor = (state: ThreadState | undefined, unread: boolean) => {
  switch (state) {
    case "failed":
      return <CircleAlertIcon className="text-destructive" />;
    case "interrupted":
    case "budget":
      return <CirclePauseIcon className="text-muted-foreground" />;
    case "needs_you":
      return <CircleHelpIcon className="text-warning" />;
    case "review":
      return <span className="bg-foreground size-2 rounded-full" />;
    default:
      break;
  }
  if (unread) return <span className="bg-foreground size-2 rounded-full" />;
  return state === "stopped" ? (
    <CircleMinusIcon className="text-faint-foreground" />
  ) : (
    <CheckIcon className="text-faint-foreground" />
  );
};

/**
 * Leading glyph of a thread row, by state: a spinner while the agent works,
 * a filled dot when a result waits to be read or reviewed, a check when
 * done, "!" when it failed, a pause when it was interrupted or the budget ran
 * out, "?" when it needs the user, a dash when stopped.
 */
export const StatusGlyph = ({
  state,
  unread = false,
  className,
}: {
  state: ThreadState | undefined;
  unread?: boolean;
  className?: string;
}) => {
  const box = cn(
    "flex size-4 shrink-0 items-center justify-center [&_svg]:size-3.5 [&_svg]:stroke-[1.75]",
    className,
  );
  const label = state ? GLYPH_LABEL[state] : undefined;
  if (state === "working") {
    return (
      <span className={box}>
        {/* A picture, not a live region: lists show one for each running row. */}
        <Spinner
          role="img"
          aria-label="Working"
          className="text-muted-foreground"
        />
      </span>
    );
  }
  const glyph = glyphFor(state, unread);
  return (
    <span
      className={box}
      role="img"
      aria-label={unread ? `${label}, unread` : label}
    >
      {glyph}
    </span>
  );
};

/** Text of any length: it gives way before the project's name beside it. */
const LONG_TEXT = "min-w-0 shrink-[999] truncate";

const LiveActivity = ({ threadId }: { threadId: Id<"conversations"> }) => {
  const live = useLiveThread(threadId, "working");
  return (
    <span className={LONG_TEXT}>{live?.activity ?? STATE_LABEL.working}</span>
  );
};

/**
 * The live part of a thread's second line: "Working…", "Ready for review ·
 * +13 −1", "Needs you", "Failed", or a one-line summary when done.
 */
export const StateLine = ({
  threadId,
  state,
  summary,
}: {
  threadId: Id<"conversations">;
  state: ThreadState;
  summary?: string;
}) => {
  switch (state) {
    case "working":
      return <LiveActivity threadId={threadId} />;
    case "needs_you":
      return <span className="text-warning shrink-0">Needs you</span>;
    case "failed":
      return <span className="text-destructive shrink-0">Failed</span>;
    case "interrupted":
    case "budget":
      return (
        <span className="text-muted-foreground shrink-0">
          {STATE_LABEL[state]}
        </span>
      );
    case "review":
      return (
        <span className="flex shrink-0 items-center gap-1.5">
          <span className="text-foreground/80">Ready for review</span>
          <DiffStat conversationId={threadId} />
        </span>
      );
    default:
      return <span className={LONG_TEXT}>{summary || STATE_LABEL[state]}</span>;
  }
};
