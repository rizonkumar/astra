import { create } from "zustand";

import type { Id } from "../../../../convex/_generated/dataModel";

/** Which project's deploy dialog is open, so any menu can open it. */
export const useDeployDialog = create<{
  projectId: Id<"projects"> | null;
  open: (projectId: Id<"projects">) => void;
  close: () => void;
}>((set) => ({
  projectId: null,
  open: (projectId) => set({ projectId }),
  close: () => set({ projectId: null }),
}));

export const openDeployDialog = (projectId: Id<"projects">) =>
  useDeployDialog.getState().open(projectId);
