"use client";

import { ChevronRightIcon, MessagesSquareIcon } from "lucide-react";
import Link from "next/link";
import { memo, useMemo, useState } from "react";
import { EmptyState } from "@/components/empty-state";
import { DraftMark } from "@/features/conversations/components/draft-mark";
import { cn } from "@/lib/utils";
import type { Doc, Id } from "../../../../../convex/_generated/dataModel";
import { useBoardDetails } from "../../hooks/use-thread-details";
import { timeBucket } from "../../lib/relative-time";
import { agentHref } from "../../lib/routes";
import {
  showsUnread,
  settleOption,
  useIsUnread,
  type BoardThread,
} from "../../lib/thread-state";
import { StateLine, StatusGlyph } from "../thread-status";
import {
  THREAD_LINK,
  GroupLabel,
  RowTime,
  RowTitle,
  titleWithDetail,
  rowBase,
  rowActive,
  rowIdle,
} from "./primitives";
import { ThreadRowFrame } from "./thread-row-frame";
import { useRowFill } from "./thread-selection";

const TimeThreadRow = memo(function TimeThreadRow({
  thread,
  detail,
  projectName,
  active,
  activeThreadId,
  now,
  onNavigate,
}: {
  thread: BoardThread;
  detail?: string;
  projectName: string | undefined;
  active: boolean;
  activeThreadId: Id<"conversations"> | null;
  now: number;
  onNavigate: () => void;
}) {
  const unread = useIsUnread(thread, activeThreadId);
  const { isMarked, isFilled } = useRowFill(thread._id, active);
  return (
    <ThreadRowFrame
      thread={{
        ...thread,
        archived: false,
        settle: settleOption(thread),
        read: showsUnread(thread.state)
          ? { unread, at: thread.updatedAt }
          : undefined,
      }}
      activeThreadId={activeThreadId}
      height="h-11 pointer-coarse:h-12"
    >
      <Link
        href={agentHref(thread.projectId, { thread: thread._id })}
        aria-current={active ? "page" : undefined}
        onClick={onNavigate}
        title={titleWithDetail(thread.title, detail)}
        {...{ [THREAD_LINK]: "" }}
        className={cn(
          rowBase,
          "h-11 items-start gap-2.5 px-2 py-1 pointer-coarse:h-12",
          isFilled ? rowActive : rowIdle,
        )}
      >
        <span className="flex h-[18px] items-center">
          <StatusGlyph state={thread.state} unread={unread} />
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="flex min-w-0 items-center gap-2">
            <RowTitle
              detail={detail}
              className={cn(
                "flex-1 text-[13px] leading-[18px] font-medium",
                isFilled || unread ? "text-foreground" : "text-foreground/85",
              )}
            >
              {thread.title}
            </RowTitle>
            {isMarked && <span className="sr-only">Selected</span>}
            {!active && <DraftMark threadId={thread._id} />}
            <RowTime at={thread.updatedAt} now={now} />
          </span>
          <span className="text-faint-foreground flex min-w-0 items-center gap-1.5 text-[11.5px] leading-4">
            {/* As wide as its name, up to a point; what the agent is doing
                gives way before it does (see `StateLine`). */}
            <span className="max-w-[45%] min-w-[3ch] truncate">
              {projectName ?? "Project"}
            </span>
            <span aria-hidden>·</span>
            <StateLine
              threadId={thread._id}
              state={thread.state}
              summary={thread.state === "done" ? "Done" : thread.summary}
            />
          </span>
        </span>
      </Link>
    </ThreadRowFrame>
  );
});

const BUCKETS = [
  { id: "recent", label: "Recent" },
  { id: "yesterday", label: "Yesterday" },
  { id: "earlier", label: "Earlier" },
] as const;

export const ByTime = ({
  board,
  projects,
  activeThreadId,
  now,
  onNavigate,
}: {
  board: BoardThread[];
  projects: Map<Id<"projects">, Doc<"projects">>;
  activeThreadId: Id<"conversations"> | null;
  now: number;
  onNavigate: () => void;
}) => {
  const [showEarlier, setShowEarlier] = useState(false);
  const details = useBoardDetails(board);
  const byBucket = useMemo(() => {
    const groups: Record<(typeof BUCKETS)[number]["id"], BoardThread[]> = {
      recent: [],
      yesterday: [],
      earlier: [],
    };
    for (const thread of board) {
      if (!thread.pinned)
        groups[timeBucket(thread.updatedAt, now)].push(thread);
    }
    return groups;
  }, [board, now]);
  if (board.length === 0) {
    return (
      <EmptyState size="inline" icon={MessagesSquareIcon}>
        No threads yet. Start one with New thread.
      </EmptyState>
    );
  }
  return (
    <div className="flex flex-col gap-2">
      {BUCKETS.map((bucket) => {
        const threads = byBucket[bucket.id];
        if (threads.length === 0) return null;
        const collapsible = bucket.id === "earlier";
        const open = !collapsible || showEarlier;
        return (
          <section key={bucket.id} aria-label={bucket.label}>
            {collapsible ? (
              <button
                type="button"
                aria-expanded={open}
                onClick={() => setShowEarlier(!open)}
                className="text-faint-foreground hover:text-foreground focus-visible:outline-ring flex h-7 w-full items-center gap-1 rounded-md px-2 text-[11.5px] font-medium focus-visible:outline-2"
              >
                {bucket.label}
                <ChevronRightIcon
                  aria-hidden
                  className={cn(
                    "size-3 transition-transform duration-(--duration-fast)",
                    open && "rotate-90",
                  )}
                />
                <span className="ml-auto font-mono tabular-nums">
                  {threads.length}
                </span>
              </button>
            ) : (
              <GroupLabel>{bucket.label}</GroupLabel>
            )}
            {open && (
              <ul className="flex flex-col gap-px">
                {threads.map((thread) => (
                  <TimeThreadRow
                    key={thread._id}
                    thread={thread}
                    detail={details.get(thread._id)}
                    projectName={projects.get(thread.projectId)?.name}
                    active={thread._id === activeThreadId}
                    activeThreadId={activeThreadId}
                    now={now}
                    onNavigate={onNavigate}
                  />
                ))}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );
};
