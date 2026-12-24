import { useQuery } from "convex/react";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";

/**
 * What the signed-in person may do in a project. The server decides; this
 * only keeps the UI from offering what it would refuse. Until the project
 * loads nobody is its owner, so owner-only queries wait for the answer.
 */
export const useProjectAccess = (projectId: Id<"projects"> | null) => {
  const project = useQuery(
    api.projects.getById,
    projectId ? { id: projectId } : "skip",
  );
  const role = project?.role ?? null;
  return {
    role,
    isLoading: project === undefined,
    isOwner: role === "owner",
    canEdit: role !== "viewer",
    /** Reads GitHub with the owner's connection, so it is theirs alone. */
    canReviewPulls: role === "owner" && Boolean(project?.git),
  };
};
