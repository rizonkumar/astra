import { create } from "zustand";

import type { Id } from "../../../../convex/_generated/dataModel";

/** A failed deploy the agent was asked to fix. */
export interface DeployFix {
  projectId: Id<"projects">;
  deploymentId: Id<"deployments">;
  /** The user was told that the agent finished. */
  announced?: boolean;
}

/** Which project's deploy dialog is open, so any menu can open it. */
export const useDeployDialog = create<{
  projectId: Id<"projects"> | null;
  /** The deploy it opens on; null for the form. */
  deploymentId: Id<"deployments"> | null;
  /** Watched so "Deploy again" can be offered once the agent is done. */
  fix: DeployFix | null;
  open: (
    projectId: Id<"projects">,
    deploymentId?: Id<"deployments"> | null,
  ) => void;
  close: () => void;
  setFix: (fix: DeployFix | null) => void;
  /** A new deploy started: the project's earlier failure is settled. */
  settleFix: (projectId: Id<"projects">) => void;
}>((set) => ({
  projectId: null,
  deploymentId: null,
  fix: null,
  open: (projectId, deploymentId = null) => set({ projectId, deploymentId }),
  close: () => set({ projectId: null, deploymentId: null }),
  setFix: (fix) => set({ fix }),
  settleFix: (projectId) =>
    set(({ fix }) => (fix?.projectId === projectId ? { fix: null } : {})),
}));

/** Opens the form, or the deploy the agent is fixing for this project. */
export const openDeployDialog = (
  projectId: Id<"projects">,
  deploymentId?: Id<"deployments">,
) => {
  const { fix, open } = useDeployDialog.getState();
  open(
    projectId,
    deploymentId ?? (fix?.projectId === projectId ? fix.deploymentId : null),
  );
};
