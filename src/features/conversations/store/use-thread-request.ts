import { create } from "zustand";

import type { Id } from "../../../../convex/_generated/dataModel";

export interface RequestedThread {
  _id: Id<"conversations">;
  projectId: Id<"projects">;
  /** A message in it to scroll to. */
  messageId?: Id<"messages"> | null;
}

interface ThreadRequestStore {
  /** The last thread something outside the agent panel asked it to open. */
  thread: RequestedThread | null;
  /** Asks the Editor layout's agent panel to open a thread. */
  request: (thread: RequestedThread) => void;
}

export const useThreadRequest = create<ThreadRequestStore>((set) => ({
  thread: null,
  request: ({ _id, projectId, messageId }) =>
    set({ thread: { _id, projectId, messageId } }),
}));
