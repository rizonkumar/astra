import { create } from "zustand";

import type { Id } from "../../../../convex/_generated/dataModel";

/** Which project's database connection is open, so any menu can open it. */
export const useDatabaseDialog = create<{
  projectId: Id<"projects"> | null;
  open: (projectId: Id<"projects">) => void;
  close: () => void;
}>((set) => ({
  projectId: null,
  open: (projectId) => set({ projectId }),
  close: () => set({ projectId: null }),
}));

export const openDatabaseDialog = (projectId: Id<"projects">) =>
  useDatabaseDialog.getState().open(projectId);
