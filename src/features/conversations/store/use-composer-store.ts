import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import type { AgentMode } from "../types";

/** Text to put back in the composer, e.g. after "Go back to here". */
export interface ComposerDraft {
  text: string;
  mode: AgentMode;
  /** Goes after what is typed already, instead of taking its place. */
  add?: boolean;
  /** The thread it belongs to; unset for whichever is open. */
  threadId?: string;
  /** Changes on every request so the same text can be restored twice. */
  nonce: number;
}

interface ComposerStore {
  /** Last mode picked in any composer; new messages start in it. */
  mode: AgentMode;
  setMode: (mode: AgentMode) => void;
  draft: ComposerDraft | null;
  setDraft: (draft: Omit<ComposerDraft, "nonce"> | null) => void;
  /** The composer's model picker is open, e.g. from an error card's "Try another model". */
  modelPickerOpen: boolean;
  setModelPickerOpen: (open: boolean) => void;
}

/** Counts requests, so two drafts in the same millisecond still differ. */
let draftRequests = 0;

export const useComposerStore = create<ComposerStore>()(
  persist(
    (set) => ({
      mode: "agent",
      setMode: (mode) => set({ mode }),
      draft: null,
      setDraft: (draft) =>
        set({ draft: draft && { ...draft, nonce: ++draftRequests } }),
      modelPickerOpen: false,
      setModelPickerOpen: (modelPickerOpen) => set({ modelPickerOpen }),
    }),
    {
      name: "flint-composer",
      storage: createJSONStorage(() => localStorage),
      partialize: (state) => ({ mode: state.mode }),
      // Rehydrated by the composer after mount to keep SSR markup stable.
      skipHydration: true,
    },
  ),
);
