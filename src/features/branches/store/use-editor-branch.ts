"use client";

import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import type { Id } from "../../../../convex/_generated/dataModel";

interface EditorBranchStore {
  /** The thread branch the editor views per project; absent: main. */
  byProject: Record<string, Id<"branches">>;
  setBranch: (projectId: Id<"projects">, branchId: Id<"branches"> | null) => void;
}

export const useEditorBranchStore = create<EditorBranchStore>()(
  persist(
    (set) => ({
      byProject: {},
      setBranch: (projectId, branchId) =>
        set((store) => {
          const byProject = { ...store.byProject };
          if (branchId) byProject[projectId] = branchId;
          else delete byProject[projectId];
          return { byProject };
        }),
    }),
    {
      name: "flint-editor-branch",
      storage: createJSONStorage(() => localStorage),
      // Rehydrated with the editor's stores (see ProjectIdLayout).
      skipHydration: true,
    },
  ),
);

/** The branch the editor shows for a project, or null for main. */
export const useEditorBranch = (projectId: Id<"projects">) =>
  useEditorBranchStore((store) => store.byProject[projectId] ?? null);
