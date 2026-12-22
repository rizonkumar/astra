"use client";

import { useQuery } from "convex/react";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { isNeedsYou, useThreadBoard } from "../lib/thread-state";

/**
 * What the sidebar and its collapsed rail share: the projects, the Board, the
 * project a "New thread" goes to, and how many threads wait on the user.
 */
export const useNavSummary = (activeProjectId: Id<"projects"> | null) => {
  const projects = useQuery(api.projects.get);
  const board = useThreadBoard();
  const newThreadProject =
    (projects?.find(({ _id }) => _id === activeProjectId)?.role !== "viewer" &&
      activeProjectId) ||
    projects?.find(({ role }) => role !== "viewer")?._id;
  const reviewCount = board?.filter((t) => isNeedsYou(t.state)).length ?? 0;
  return { projects, board, newThreadProject, reviewCount };
};
