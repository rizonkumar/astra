import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import { followOtherTabs } from "@/features/settings/lib/follow-tabs";

interface DiffPreferences {
  /** Long lines wrap instead of scrolling sideways (saved in this browser). */
  wrap: boolean;
  setWrap: (wrap: boolean) => void;
  /** Old and new lines side by side, where there is room for both. */
  split: boolean;
  setSplit: (split: boolean) => void;
}

export const useDiffPreferences = create<DiffPreferences>()(
  persist(
    (set) => ({
      wrap: true,
      setWrap: (wrap) => set({ wrap }),
      split: false,
      setSplit: (split) => set({ split }),
    }),
    {
      name: "flint-diff",
      storage: createJSONStorage(() => localStorage),
    },
  ),
);

followOtherTabs(useDiffPreferences);
