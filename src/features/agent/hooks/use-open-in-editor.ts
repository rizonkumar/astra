"use client";

import { useConvex } from "convex/react";
import { usePathname, useRouter } from "next/navigation";
import { useCallback } from "react";
import { toast } from "sonner";

import { useEditorBranchStore } from "@/features/branches/store/use-editor-branch";
import { flushAllSaves } from "@/features/editor/lib/autosave";
import { useEditorStore } from "@/features/editor/store/use-editor-store";
import { useWorkspaceStore } from "@/features/projects/components/workspace/use-workspace-store";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { editorHref } from "../lib/routes";

/**
 * Opens a project path in the Editor layout: pins it as the active tab (via
 * the editor store's public API) and navigates to the IDE. With `thread`, the
 * editor shows the thread's branch while it is open, and main otherwise.
 */
export const useOpenInEditor = () => {
  const convex = useConvex();
  const router = useRouter();
  const pathname = usePathname();

  return useCallback(
    async (
      projectId: Id<"projects">,
      path: string,
      thread?: Id<"conversations">,
    ) => {
      const [fileId, threadBranch] = await Promise.all([
        convex.query(api.checkpoints.findFile, { projectId, path }),
        thread
          ? convex.query(api.branches.forConversation, {
              conversationId: thread,
            })
          : null,
      ]);
      const branchId =
        threadBranch?.status === "open" ? threadBranch._id : null;
      // A file only the branch has opens by path.
      const branchOnly =
        !fileId &&
        branchId !== null &&
        (await convex.query(api.branches.fileAtPath, { branchId, path })) !==
          null;
      if (!fileId && !branchOnly) {
        toast.error(`"${path}" no longer exists.`);
        return;
      }
      // Load persisted tabs first so opening this file doesn't drop them.
      await useEditorStore.persist.rehydrate();
      await useWorkspaceStore.persist.rehydrate();
      await useEditorBranchStore.persist.rehydrate();
      if (thread) {
        // Unsaved edits land where they were made before the view switches.
        try {
          await flushAllSaves(async () => undefined);
        } catch {
          toast.error("Couldn't save your edits. Try again.");
          return;
        }
        useEditorBranchStore.getState().setBranch(projectId, branchId);
      }
      if (fileId) {
        useEditorStore.getState().openFile(projectId, fileId, { pinned: true });
      } else {
        useEditorBranchStore.getState().openPath(projectId, path);
      }
      useWorkspaceStore.getState().setMainView("code");
      useWorkspaceStore.getState().setMobilePane("code");
      const inEditor = pathname?.startsWith(editorHref(projectId));
      if (!inEditor) router.push(editorHref(projectId, { thread }));
    },
    [convex, router, pathname],
  );
};
