import { create } from "zustand";

import type { Id } from "../../../../convex/_generated/dataModel";

/** Which project's people are open, so any menu can open them. */
export const usePeopleDialog = create<{
  projectId: Id<"projects"> | null;
  open: (projectId: Id<"projects">) => void;
  close: () => void;
}>((set) => ({
  projectId: null,
  open: (projectId) => set({ projectId }),
  close: () => set({ projectId: null }),
}));

export const openPeopleDialog = (projectId: Id<"projects">) =>
  usePeopleDialog.getState().open(projectId);
