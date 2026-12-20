"use client";

import { useQuery } from "convex/react";

import { Spinner } from "@/components/ui/spinner";
import { StackMark } from "@/features/templates/components/stack-mark";
import { cn } from "@/lib/utils";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { STATE_LABEL, type ThreadState } from "../lib/thread-state";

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
      aria-label={`${stat.added} lines added, ${stat.removed} removed`}
    >
      <span className="text-ai">+{stat.added}</span>{" "}
      <span className="text-destructive">−{stat.removed}</span>
    </span>
  );
};

/**
 * Leading glyph of a thread row: a spinner while the agent works, otherwise
 * the project's stack mark (or a small state dot where the project is
 * already shown, e.g. under its folder).
 */
export const StatusGlyph = ({
  state,
  template,
  dotOnly,
}: {
  state: ThreadState | undefined;
  template?: string;
  dotOnly?: boolean;
}) => {
  if (state === "working") {
    return (
      <span className="flex size-4 shrink-0 items-center justify-center">
        <Spinner
          aria-label="Working"
          className="text-muted-foreground size-3.5"
        />
      </span>
    );
  }
  if (dotOnly) {
    return (
      <span className="flex size-4 shrink-0 items-center justify-center">
        <span
          aria-hidden
          className={cn(
            "size-1.5 rounded-full",
            state === "failed"
              ? "bg-destructive"
              : state === "needs_you"
                ? "bg-warning"
                : "bg-faint-foreground/50",
          )}
        />
      </span>
    );
  }
  return (
    <span className="flex size-4 shrink-0 items-center justify-center">
      <StackMark template={template} className="size-3.5" />
    </span>
  );
};

/**
 * The live part of a thread's second line: "Working…", "Ready for review ·
 * +13 −1", "Needs you", "Failed", or a one-line summary when done.
 */
export const StateLine = ({
  threadId,
  state,
  activity,
  summary,
}: {
  threadId: Id<"conversations">;
  state: ThreadState;
  activity?: string | null;
  summary?: string;
}) => {
  switch (state) {
    case "working":
      return (
        <span className="truncate">{activity ?? STATE_LABEL.working}</span>
      );
    case "needs_you":
      return <span className="text-warning truncate">Needs you</span>;
    case "failed":
      return <span className="text-destructive truncate">Failed</span>;
    case "review":
      return (
        <span className="flex min-w-0 items-center gap-1.5">
          <span className="text-foreground/80 truncate">Ready for review</span>
          <DiffStat conversationId={threadId} />
        </span>
      );
    default:
      return <span className="truncate">{summary || STATE_LABEL[state]}</span>;
  }
};

/** Small dot for threads that finished since the user last opened them. */
export const UnreadDot = ({ unread }: { unread: boolean }) =>
  unread ? (
    <span
      className="bg-foreground size-1.5 shrink-0 rounded-full"
      title="Unread"
    >
      <span className="sr-only">Unread</span>
    </span>
  ) : null;
