import type { FunctionReturnType } from "convex/server";

import type { api } from "../../../../convex/_generated/api";

/** A thread as `threadBoard.attention` reports it. */
export type WatchedThread = FunctionReturnType<
  typeof api.threadBoard.attention
>[number];

export type ThreadStatus = WatchedThread["status"];

/** What a notification says about a thread; a stopped run says nothing. */
export const NOTICE: Partial<Record<ThreadStatus, string>> = {
  waiting: "Waiting for your answer",
  completed: "Finished",
  failed: "Stopped with an error",
  budget: "Stopped: monthly budget reached",
};

export const statusesOf = (threads: WatchedThread[]) =>
  new Map(threads.map((thread) => [thread._id, thread.status]));

/**
 * Threads whose run just finished, failed or asked something: they were
 * running (or waiting) in `before` and changed since. Threads seen for the
 * first time are left out, so opening Flint never announces old runs.
 */
export const newlyNeedingAttention = (
  before: ReadonlyMap<string, ThreadStatus>,
  threads: WatchedThread[],
) =>
  threads.filter((thread) => {
    const previous = before.get(thread._id);
    return (
      (previous === "processing" || previous === "waiting") &&
      previous !== thread.status &&
      NOTICE[thread.status] !== undefined
    );
  });

const COUNT_PREFIX = /^\(\d+\) /;

/** "(2) Projects · Flint": the title with a count, replacing an earlier one. */
export const titleWithCount = (title: string, count: number) => {
  const plain = title.replace(COUNT_PREFIX, "");
  return count > 0 ? `(${count}) ${plain}` : plain;
};
