"use client";

import { useQuery } from "convex/react";
import { useEffect } from "react";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import { useShared } from "@/hooks/use-shared";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import type { ThreadState } from "../../../../convex/threadBoard";

export type { ThreadState };

/** A thread as the status-aware lists see it (see `threadBoard.board`). */
export type BoardThread = NonNullable<
  ReturnType<typeof useThreadBoard>
>[number];

/** Recent threads with live state; undefined while loading. */
export const useThreadBoard = () => useShared(useQuery(api.threadBoard.board));

/**
 * What a running thread is doing. Every row asks for its own, so a streaming
 * reply updates that row and not the whole list.
 */
export const useLiveThread = (
  threadId: Id<"conversations">,
  state: ThreadState,
) =>
  useQuery(
    api.threadBoard.live,
    state === "working" || state === "needs_you"
      ? { conversationId: threadId }
      : "skip",
  );

/**
 * Board columns, in order. "Needs you" is everything waiting on the user: a
 * question, changes to review, or a run that failed or stopped. Settling a
 * thread moves it to Done.
 */
export const COLUMNS = [
  { id: "running", label: "Running", states: ["working"] },
  {
    id: "review",
    label: "Needs you",
    states: [
      "needs_you",
      "review",
      "failed",
      "interrupted",
      "budget",
      "stopped",
    ],
  },
  { id: "done", label: "Done", states: ["done"] },
] as const satisfies {
  id: string;
  label: string;
  states: readonly ThreadState[];
}[];

export type ColumnId = (typeof COLUMNS)[number]["id"];

/** The Board column a thread sits in. */
export const columnOf = (thread: { state: ThreadState }): ColumnId =>
  COLUMNS.find((column) =>
    (column.states as readonly string[]).includes(thread.state),
  )?.id ?? "done";

/** A `?status=` value as a filter: a column id, or "all" for anything else. */
export const parseStatusFilter = (value: string | null): "all" | ColumnId =>
  COLUMNS.find((column) => column.id === value)?.id ?? "all";

/** States that wait on the user: the "Needs you" column and the Review count. */
export const isNeedsYou = (state: ThreadState) =>
  (COLUMNS[1].states as readonly ThreadState[]).includes(state);

export const STATE_LABEL: Record<ThreadState, string> = {
  working: "Working…",
  needs_you: "Needs you",
  review: "Ready for review",
  done: "Done",
  failed: "Failed",
  interrupted: "Interrupted",
  budget: "Budget reached",
  stopped: "Stopped",
};

/** Which settle item a thread's menu offers: settle it, unsettle it, or neither. */
export const settleOption = (
  board: { settled?: boolean; settleable?: boolean } | undefined,
): "settle" | "unsettle" | undefined => {
  if (board?.settled) return "unsettle";
  return board?.settleable ? "settle" : undefined;
};

/** A thread's state when the Board hasn't loaded it yet: from its last message. */
export const fallbackThreadState = (
  status: string | null | undefined,
): ThreadState => (status === "processing" ? "working" : "done");

const FINISHED: ThreadState[] = [
  "review",
  "done",
  "failed",
  "interrupted",
  "budget",
  "needs_you",
];

const SEEN_KEY = "flint-seen-threads";
const MAX_SEEN = 300;

/** Seen markers worth keeping: the most recent `MAX_SEEN` of them. */
export const withSeen = (
  seen: Record<string, number>,
  updates: Record<string, number>,
) => {
  let changed = false;
  const next = { ...seen };
  for (const [threadId, at] of Object.entries(updates)) {
    if ((next[threadId] ?? 0) >= at) continue;
    next[threadId] = at;
    changed = true;
  }
  if (!changed) return null;
  return Object.fromEntries(
    Object.entries(next)
      .sort((a, b) => b[1] - a[1])
      .slice(0, MAX_SEEN),
  );
};

interface SeenStore {
  /** Threads that finished before this were never "unread". */
  since: number;
  seen: Record<string, number>;
  markSeen: (threadId: string, at: number) => void;
  /** Marks many threads at once: one sort and one write, not one per thread. */
  markManySeen: (entries: { threadId: string; at: number }[]) => void;
  /** Makes what happened in a thread at `at` new again. */
  markUnread: (threadId: string, at: number) => void;
}

/** When the user last looked at each thread (this browser only). */
export const useSeenThreads = create<SeenStore>()(
  persist(
    (set) => ({
      since: Date.now(),
      seen: {},
      markSeen: (threadId, at) =>
        set((store) => {
          const seen = withSeen(store.seen, { [threadId]: at });
          return seen ? { seen } : store;
        }),
      markManySeen: (entries) =>
        set((store) => {
          const seen = withSeen(
            store.seen,
            Object.fromEntries(entries.map((e) => [e.threadId, e.at])),
          );
          return seen ? { seen } : store;
        }),
      markUnread: (threadId, at) =>
        set(({ seen }) => ({ seen: { ...seen, [threadId]: at - 1 } })),
    }),
    {
      name: SEEN_KEY,
      storage: createJSONStorage(() => localStorage),
      skipHydration: true,
    },
  ),
);

/**
 * Reads what was seen, and again whenever another tab marks something. The
 * first time ever it saves when that was, so what happens from then on is new
 * after a reload too.
 */
export const syncSeenThreads = () => {
  const first = localStorage.getItem(SEEN_KEY) === null;
  if (first) {
    useSeenThreads.setState(({ since }) => ({ since }));
  } else {
    void useSeenThreads.persist.rehydrate();
  }
  const onStorage = (event: StorageEvent) => {
    if (event.key === SEEN_KEY && event.newValue !== null) {
      void useSeenThreads.persist.rehydrate();
    }
  };
  window.addEventListener("storage", onStorage);
  return () => window.removeEventListener("storage", onStorage);
};

/**
 * Marks the open thread as seen while its tab is in view. What happens in a
 * hidden tab stays unread until the user is back.
 */
export const useMarkSeen = (
  threadId: string | null | undefined,
  updatedAt: number | undefined,
) => {
  const markSeen = useSeenThreads((store) => store.markSeen);
  useEffect(() => {
    if (!threadId || !updatedAt) return;
    const mark = () => {
      if (document.visibilityState === "visible") markSeen(threadId, updatedAt);
    };
    mark();
    document.addEventListener("visibilitychange", mark);
    return () => document.removeEventListener("visibilitychange", mark);
  }, [markSeen, threadId, updatedAt]);
};

/**
 * Whether a thread's row tells read from unread. In the other states it still
 * asks for something after it was read, and shows that instead.
 */
export const showsUnread = (state: ThreadState) => state === "done";

/** Finished since the user last opened it (and not open right now). */
export const useIsUnread = (
  thread: { _id: Id<"conversations">; updatedAt: number; state: ThreadState },
  activeThreadId: Id<"conversations"> | null,
) => {
  const seenAt = useSeenThreads(
    (store) => store.seen[thread._id] ?? store.since,
  );
  return (
    thread._id !== activeThreadId &&
    FINISHED.includes(thread.state) &&
    thread.updatedAt > seenAt
  );
};
