import { v } from "convex/values";

/**
 * What a notification says about a thread: in the page, in a push and in a
 * message to Slack or Discord. A stopped run says nothing.
 */
export const RUN_NOTICES = {
  waiting: "Waiting for your answer",
  completed: "Finished",
  failed: "Stopped with an error",
  budget: "Stopped: monthly budget reached",
} as const;

export type NoticeStatus = keyof typeof RUN_NOTICES;

export const noticeStatus = v.union(
  v.literal("waiting"),
  v.literal("completed"),
  v.literal("failed"),
  v.literal("budget"),
);

/** Notifications about one thread replace each other through this. */
export const threadTag = (threadId: string) => `flint-${threadId}`;
