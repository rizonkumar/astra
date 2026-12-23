import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

interface DiffPreferences {
  /** Long lines wrap instead of scrolling sideways (saved in this browser). */
  wrap: boolean;
  setWrap: (wrap: boolean) => void;
}

export const useDiffPreferences = create<DiffPreferences>()(
  persist((set) => ({ wrap: true, setWrap: (wrap) => set({ wrap }) }), {
    name: "flint-diff",
    storage: createJSONStorage(() => localStorage),
  }),
);
