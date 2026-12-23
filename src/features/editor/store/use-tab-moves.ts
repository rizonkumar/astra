import { create } from "zustand";

import type { Id } from "../../../../convex/_generated/dataModel";
import type { GroupIndex } from "./use-editor-store";

export interface DraggedTab {
  projectId: Id<"projects">;
  fileId: Id<"files">;
  group: GroupIndex;
  isPinned: boolean;
}

/** What a screen reader hears after a tab moved, or couldn't. */
export interface TabMoveNotice {
  projectId: Id<"projects">;
  fileId: Id<"files">;
  /** Where it is now; null when it was at the edge already. */
  place: {
    position: number;
    count: number;
    side: "left" | "right" | null;
  } | null;
  nonce: number;
}

interface TabMovesStore {
  dragged: DraggedTab | null;
  notice: TabMoveNotice | null;
  startDrag: (tab: DraggedTab) => void;
  endDrag: () => void;
  announce: (notice: Omit<TabMoveNotice, "nonce">) => void;
}

let notices = 0;

/** The tab being dragged and the last move; nothing here is saved. */
export const useTabMoves = create<TabMovesStore>((set) => ({
  dragged: null,
  notice: null,
  startDrag: (dragged) => set({ dragged }),
  endDrag: () => set({ dragged: null }),
  announce: (notice) => set({ notice: { ...notice, nonce: ++notices } }),
}));
