import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import type { AgentMode } from "../types";

/** Text to put back in the composer, e.g. after "Edit from here". */
export interface ComposerDraft {
  text: string;
  mode: AgentMode;
  /** Changes on every request so the same text can be restored twice. */
  nonce: number;
}

interface ComposerStore {
  /** Last mode picked in any composer; new messages start in it. */
  mode: AgentMode;
  setMode: (mode: AgentMode) => void;
  draft: ComposerDraft | null;
  setDraft: (draft: Omit<ComposerDraft, "nonce"> | null) => void;
}

export const useComposerStore = create<ComposerStore>()(
  persist(
    (set) => ({
      mode: "agent",
      setMode: (mode) => set({ mode }),
      draft: null,
      setDraft: (draft) =>
        set({ draft: draft && { ...draft, nonce: Date.now() } }),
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
