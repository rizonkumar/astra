import { create } from "zustand";

import type { Id } from "../../../../convex/_generated/dataModel";

/** An earlier prompt that is open for editing in its thread. */
export interface PromptEdit {
  messageId: Id<"messages">;
  /** Its own files that stay with it. */
  kept: Id<"_storage">[];
  sending: boolean;
}

interface PromptEditStore {
  /** By thread, so an edit is still open after a look at another one. */
  edits: Record<string, PromptEdit>;
  open: (
    threadId: Id<"conversations">,
    edit: Omit<PromptEdit, "sending">,
  ) => void;
  /** Changes an edit that is still of this message. */
  patch: (
    threadId: Id<"conversations">,
    messageId: Id<"messages">,
    next: Partial<Omit<PromptEdit, "messageId">>,
  ) => void;
  close: (threadId: Id<"conversations">, messageId: Id<"messages">) => void;
}

/** The text and new files are in the draft store, under `editDraftKey`. */
export const usePromptEdit = create<PromptEditStore>((set) => ({
  edits: {},
  open: (threadId, edit) =>
    set(({ edits }) => ({
      edits: { ...edits, [threadId]: { ...edit, sending: false } },
    })),
  patch: (threadId, messageId, next) =>
    set(({ edits }) => {
      const edit = edits[threadId];
      return edit?.messageId === messageId
        ? { edits: { ...edits, [threadId]: { ...edit, ...next } } }
        : { edits };
    }),
  close: (threadId, messageId) =>
    set(({ edits }) => {
      if (edits[threadId]?.messageId !== messageId) return { edits };
      const rest = { ...edits };
      delete rest[threadId];
      return { edits: rest };
    }),
}));
