import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import { DEFAULT_SIZE, type PanelSize } from "../lib/panel-size";

export type SectionId = "text" | "type" | "colour" | "spacing" | "corners";

interface PanelStore extends PanelSize {
  folded: SectionId[];
  setSize: (size: Partial<PanelSize>) => void;
  setFolded: (section: SectionId, folded: boolean) => void;
}

/** How the visual editing panel looks, saved in this browser. */
export const usePanelStore = create<PanelStore>()(
  persist(
    (set) => ({
      ...DEFAULT_SIZE,
      folded: [],
      setSize: (size) => set(size),
      setFolded: (section, folded) =>
        set((store) => {
          const others = store.folded.filter((id) => id !== section);
          return { folded: folded ? [...others, section] : others };
        }),
    }),
    {
      name: "flint-visual-edit",
      storage: createJSONStorage(() => localStorage),
    },
  ),
);
