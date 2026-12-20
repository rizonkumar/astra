"use client";

import { useQuery } from "convex/react";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import type { ThreadState } from "../../../../convex/threadBoard";

export type { ThreadState };

/** A thread as the status-aware lists see it (see `threadBoard.board`). */
export type BoardThread = NonNullable<
  ReturnType<typeof useThreadBoard>
>[number];

/** Recent threads with live state; undefined while loading. */
export const useThreadBoard = () => useQuery(api.threadBoard.board);

/** Board columns, in order. "Needs you" waits on the user, like a review. */
export const COLUMNS = [
  { id: "running", label: "Running", states: ["working"] },
  {
    id: "review",
    label: "Waiting for review",
    states: ["needs_you", "review"],
  },
  {
    id: "done",
    label: "Done",
    states: ["done", "failed", "interrupted", "stopped"],
  },
] as const satisfies {
  id: string;
  label: string;
  states: readonly ThreadState[];
}[];

export const STATE_LABEL: Record<ThreadState, string> = {
  working: "Working…",
  needs_you: "Needs you",
  review: "Ready for review",
  done: "Done",
  failed: "Failed",
  interrupted: "Interrupted",
  stopped: "Stopped",
};

const FINISHED: ThreadState[] = [
  "review",
  "done",
  "failed",
  "interrupted",
  "needs_you",
];

const MAX_SEEN = 300;

interface SeenStore {
  /** Threads that finished before this were never "unread". */
  since: number;
  seen: Record<string, number>;
  markSeen: (threadId: string, at: number) => void;
}

/** When the user last looked at each thread (this browser only). */
export const useSeenThreads = create<SeenStore>()(
  persist(
    (set) => ({
      since: Date.now(),
      seen: {},
      markSeen: (threadId, at) =>
        set((store) => {
          if ((store.seen[threadId] ?? 0) >= at) return store;
          const entries = Object.entries({ ...store.seen, [threadId]: at })
            .sort((a, b) => b[1] - a[1])
            .slice(0, MAX_SEEN);
          return { seen: Object.fromEntries(entries) };
        }),
    }),
    {
      name: "flint-seen-threads",
      storage: createJSONStorage(() => localStorage),
      skipHydration: true,
    },
  ),
);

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
