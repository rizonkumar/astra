import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import type { AgentMode } from "../types";

interface ComposerStore {
  /** Last mode picked in any composer; new messages start in it. */
  mode: AgentMode;
  setMode: (mode: AgentMode) => void;
}

export const useComposerStore = create<ComposerStore>()(
  persist(
    (set) => ({
      mode: "agent",
      setMode: (mode) => set({ mode }),
    }),
    {
      name: "flint-composer",
      storage: createJSONStorage(() => localStorage),
      // Rehydrated by the composer after mount to keep SSR markup stable.
      skipHydration: true,
    },
  ),
);
