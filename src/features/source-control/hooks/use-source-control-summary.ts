"use client";

import type { Id } from "../../../../convex/_generated/dataModel";
import { useGitStatus } from "./use-git-status";

export interface SourceControlSummary {
  connected: boolean;
  /** Null until connected (or while loading). */
  branch: string | null;
  changedCount: number;
  /** A push or pull is running in the background. */
  syncing: boolean;
}

/** Branch and change count for the status bar and the activity bar badge. */
export const useSourceControlSummary = (
  projectId: Id<"projects">,
): SourceControlSummary => {
  const status = useGitStatus(projectId);
  if (!status?.connected) {
    return { connected: false, branch: null, changedCount: 0, syncing: false };
  }
  return {
    connected: true,
    branch: status.branch,
    changedCount: status.changes.length,
    syncing: status.sync?.state === "running",
  };
};
