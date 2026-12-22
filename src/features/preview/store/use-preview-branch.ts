"use client";

import { useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { create } from "zustand";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";

export type OpenBranch = FunctionReturnType<
  typeof api.branches.listOpen
>[number];

interface PreviewBranchStore {
  /** The thread branch the Editor's preview runs, per project; absent: main. */
  byProject: Record<string, Id<"branches"> | null>;
  setBranch: (
    projectId: Id<"projects">,
    branchId: Id<"branches"> | null,
  ) => void;
}

const usePreviewBranchStore = create<PreviewBranchStore>()((set) => ({
  byProject: {},
  setBranch: (projectId, branchId) =>
    set((store) => ({
      byProject: { ...store.byProject, [projectId]: branchId },
    })),
}));

/** What the Editor's preview runs. A branch that was merged or discarded shows main again. */
export const usePreviewBranch = (projectId: Id<"projects">) => {
  const branches = useQuery(api.branches.listOpen, { projectId }) ?? [];
  const picked = usePreviewBranchStore((store) => store.byProject[projectId]);
  const setBranch = usePreviewBranchStore((store) => store.setBranch);
  return {
    branch: branches.find((branch) => branch._id === picked) ?? null,
    branches,
    show: (branchId: Id<"branches"> | null) => setBranch(projectId, branchId),
  };
};
