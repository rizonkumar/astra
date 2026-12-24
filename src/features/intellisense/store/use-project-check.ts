import { create } from "zustand";

import type { Id } from "../../../../convex/_generated/dataModel";
import { NO_CHECK, type ProjectCheck } from "../lib/project-check";
import { requestIntel, restartIntel } from "./use-intel-store";

interface ProjectCheckStore extends ProjectCheck {
  /** The project a check was asked for, until its language service takes it. */
  requested: Id<"projects"> | null;
  /** Stops the running check; set while a language service runs. */
  stopRunning: (() => void) | null;
  check: (projectId: Id<"projects">) => void;
  stop: () => void;
  /** Forgets the check, for example when the project closes. */
  reset: () => void;
}

/** The last check of every file in the project, which only runs when asked. */
export const useProjectCheckStore = create<ProjectCheckStore>((set, get) => ({
  ...NO_CHECK,
  requested: null,
  stopRunning: null,
  check: (projectId) => {
    const { status } = get();
    if (status === "waiting" || status === "checking") return;
    if (status === "failed") restartIntel();
    else requestIntel();
    set({ ...NO_CHECK, status: "waiting", requested: projectId });
  },
  stop: () => {
    const { requested, stopRunning } = get();
    if (requested) set({ ...NO_CHECK, requested: null });
    else stopRunning?.();
  },
  reset: () => set({ ...NO_CHECK, requested: null }),
}));
