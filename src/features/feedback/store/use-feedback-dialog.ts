import { create } from "zustand";

import type { FeedbackKind } from "../../../../convex/lib/feedbackLimits";

interface FeedbackDraft {
  kind: FeedbackKind;
  message: string;
}

interface FeedbackDialogState {
  isOpen: boolean;
  /** It is on its way; closing the dialog now would hide a failure. */
  sending: boolean;
  /** Kept while the dialog is closed, until it is sent. */
  draft: FeedbackDraft;
  setOpen: (isOpen: boolean) => void;
  setSending: (sending: boolean) => void;
  setDraft: (draft: Partial<FeedbackDraft>) => void;
  finish: () => void;
}

const EMPTY: FeedbackDraft = { kind: "problem", message: "" };

export const useFeedbackDialog = create<FeedbackDialogState>((set) => ({
  isOpen: false,
  sending: false,
  draft: EMPTY,
  setOpen: (isOpen) => set((state) => (state.sending ? state : { isOpen })),
  setSending: (sending) => set({ sending }),
  setDraft: (draft) =>
    set((state) => ({ draft: { ...state.draft, ...draft } })),
  finish: () => set({ isOpen: false, sending: false, draft: EMPTY }),
}));

export const openFeedback = () => useFeedbackDialog.getState().setOpen(true);
