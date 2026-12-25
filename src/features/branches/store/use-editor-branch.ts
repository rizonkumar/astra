"use client";

import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import type { Id } from "../../../../convex/_generated/dataModel";

interface EditorBranchStore {
  /** The thread branch the editor views per project; absent: main. */
  byProject: Record<string, Id<"branches">>;
  /**
   * A file only the branch has (main has no file id for it), open in the
   * editor by path per project, in place of the active tab.
   */
  pathByProject: Record<string, string>;
  setBranch: (
    projectId: Id<"projects">,
    branchId: Id<"branches"> | null,
  ) => void;
  openPath: (projectId: Id<"projects">, path: string | null) => void;
}

export const useEditorBranchStore = create<EditorBranchStore>()(
  persist(
    (set) => ({
      byProject: {},
      pathByProject: {},
      setBranch: (projectId, branchId) =>
        set((store) => {
          const byProject = { ...store.byProject };
          if (branchId) byProject[projectId] = branchId;
          else delete byProject[projectId];
          // A branch-only file belongs to the branch it was opened on.
          const pathByProject = { ...store.pathByProject };
          delete pathByProject[projectId];
          return { byProject, pathByProject };
        }),
      openPath: (projectId, path) =>
        set((store) => {
          const pathByProject = { ...store.pathByProject };
          if (path) pathByProject[projectId] = path;
          else delete pathByProject[projectId];
          return { pathByProject };
        }),
    }),
    {
      name: "flint-editor-branch",
      storage: createJSONStorage(() => localStorage),
      // Rehydrated with the editor's stores (see ProjectIdLayout).
      skipHydration: true,
      partialize: (store) => ({ byProject: store.byProject }),
    },
  ),
);

/** The branch the editor shows for a project, or null for main. */
export const useEditorBranch = (projectId: Id<"projects">) =>
  useEditorBranchStore((store) => store.byProject[projectId] ?? null);

/** The branch-only file open by path in the editor, or null. */
export const useEditorBranchPath = (projectId: Id<"projects">) =>
  useEditorBranchStore((store) =>
    store.byProject[projectId]
      ? (store.pathByProject[projectId] ?? null)
      : null,
  );

/**
 * The autosave key of a branch-only file. Main has no file id for it, so the
 * editor's per-file machinery (pending saves, save state) runs on this key.
 */
export const branchFileKey = (branchId: Id<"branches">, path: string) =>
  `branch:${branchId}:${path}` as Id<"files">;

/** Whether an editor's file id is such a key, and not a file's own. */
export const isBranchFileKey = (id: string) => id.startsWith("branch:");
