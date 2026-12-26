"use client";

import type { Id } from "../../../../convex/_generated/dataModel";
import { useGitStatus } from "./use-git-status";

export interface SourceControlSummary {
  connected: boolean;
  /** Loading, or it couldn't: whether there is a repository isn't known. */
  unknown: boolean;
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
    return {
      connected: false,
      unknown: !status || "loadError" in status,
      branch: null,
      changedCount: 0,
      syncing: false,
    };
  }
  return {
    connected: true,
    unknown: false,
    branch: status.branch,
    changedCount: status.changes.length,
    syncing: status.sync?.state === "running",
  };
};
