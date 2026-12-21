"use client";

import {
  ChevronRightIcon,
  GitBranchIcon,
  MessagesSquareIcon,
} from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { EmptyState } from "@/components/empty-state";
import { cn } from "@/lib/utils";
import type { Doc, Id } from "../../../../../convex/_generated/dataModel";
import { timeBucket } from "../../lib/relative-time";
import { agentHref } from "../../lib/routes";
import { useIsUnread, type BoardThread } from "../../lib/thread-state";
import { StateLine, StatusGlyph } from "../thread-status";
import { settleOption } from "../../lib/thread-state";
import {
  THREAD_LINK,
  GroupLabel,
  RowTime,
  rowBase,
  rowActive,
  rowIdle,
} from "./primitives";
import { ThreadRowFrame } from "./thread-row-frame";

const TimeThreadRow = ({
  thread,
  project,
  active,
  activeThreadId,
  now,
  onNavigate,
}: {
  thread: BoardThread;
  project: Doc<"projects"> | undefined;
  active: boolean;
  activeThreadId: Id<"conversations"> | null;
  now: number;
  onNavigate: () => void;
}) => {
  const unread = useIsUnread(thread, activeThreadId);
  const branch = project?.git?.branch;
  return (
    <ThreadRowFrame
      thread={{ ...thread, archived: false, settle: settleOption(thread) }}
      activeThreadId={activeThreadId}
      height="h-11 pointer-coarse:h-12"
    >
      <Link
        href={agentHref(thread.projectId, { thread: thread._id })}
        aria-current={active ? "page" : undefined}
        onClick={onNavigate}
        title={thread.title}
        {...{ [THREAD_LINK]: "" }}
        className={cn(
          rowBase,
          "h-11 items-start gap-2.5 px-2 py-1 pointer-coarse:h-12",
          active ? rowActive : rowIdle,
        )}
      >
        <span className="flex h-[18px] items-center">
          <StatusGlyph state={thread.state} unread={unread} />
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="flex min-w-0 items-center gap-2">
            <span
              className={cn(
                "min-w-0 flex-1 truncate text-[13px] leading-[18px] font-medium",
                active || unread ? "text-foreground" : "text-foreground/85",
              )}
            >
              {thread.title}
            </span>
            <RowTime at={thread.updatedAt} now={now} />
          </span>
          <span className="text-faint-foreground flex min-w-0 items-center gap-1.5 text-[11.5px] leading-4">
            <span className="max-w-[45%] shrink-0 truncate">
              {project?.name ?? "Project"}
            </span>
            {branch && (
              <span className="flex min-w-0 shrink items-center gap-0.5">
                <GitBranchIcon aria-hidden className="size-3 shrink-0" />
                <span className="truncate font-mono text-[11px]">{branch}</span>
              </span>
            )}
            <span aria-hidden>·</span>
            <StateLine
              threadId={thread._id}
              state={thread.state}
              activity={thread.activity}
              summary={thread.state === "done" ? "Done" : thread.summary}
            />
          </span>
        </span>
      </Link>
    </ThreadRowFrame>
  );
};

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
                    project={projects.get(thread.projectId)}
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
