/**
 * What a notification says about a thread, in the page and in a push. A
 * stopped run says nothing.
 */
export const RUN_NOTICES = {
  waiting: "Waiting for your answer",
  completed: "Finished",
  failed: "Stopped with an error",
  budget: "Stopped: monthly budget reached",
} as const;

export type NoticeStatus = keyof typeof RUN_NOTICES;

/** Notifications about one thread replace each other through this. */
export const threadTag = (threadId: string) => `flint-${threadId}`;
