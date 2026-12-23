import { create } from "zustand";

import type { Id } from "../../../../convex/_generated/dataModel";

/** Which thread's public link is open, so any menu can open it. */
export const useShareThreadDialog = create<{
  conversationId: Id<"conversations"> | null;
  open: (conversationId: Id<"conversations">) => void;
  close: () => void;
}>((set) => ({
  conversationId: null,
  open: (conversationId) => set({ conversationId }),
  close: () => set({ conversationId: null }),
}));

export const openShareThread = (conversationId: Id<"conversations">) =>
  useShareThreadDialog.getState().open(conversationId);
