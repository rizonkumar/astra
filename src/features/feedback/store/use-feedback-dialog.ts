import { create } from "zustand";

interface FeedbackDialogState {
  isOpen: boolean;
  setOpen: (isOpen: boolean) => void;
}

export const useFeedbackDialog = create<FeedbackDialogState>((set) => ({
  isOpen: false,
  setOpen: (isOpen) => set({ isOpen }),
}));

export const openFeedback = () => useFeedbackDialog.getState().setOpen(true);
