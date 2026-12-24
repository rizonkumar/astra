"use client";

import { useConvex } from "convex/react";
import { usePathname, useRouter } from "next/navigation";
import { useCallback } from "react";
import { toast } from "sonner";

import {
  branchFileKey,
  useEditorBranchStore,
} from "@/features/branches/store/use-editor-branch";
import { flushAllSaves } from "@/features/editor/lib/autosave";
import {
  revealInEditor,
  type RevealTarget,
} from "@/features/editor/lib/editor-bridge";
import { useEditorStore } from "@/features/editor/store/use-editor-store";
import { useWorkspaceStore } from "@/features/projects/components/workspace/use-workspace-store";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { editorHref } from "../lib/routes";

interface Place {
  /** The branch whose copy to show, null: main's; absent: the thread's. */
  branchId?: Id<"branches"> | null;
  /** Where to go in the file. */
  target?: RevealTarget;
}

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
      { branchId: asked, target }: Place = {},
    ) => {
      const picksBranch = asked !== undefined;
      const [fileId, threadBranch, askedFile] = await Promise.all([
        convex.query(api.checkpoints.findFile, { projectId, path }),
        thread && !picksBranch
          ? convex.query(api.branches.forConversation, {
              conversationId: thread,
            })
          : null,
        asked
          ? convex.query(api.branches.fileAtPath, { branchId: asked, path })
          : null,
      ]);
      let branchId = threadBranch?.status === "open" ? threadBranch._id : null;
      // A merged or discarded branch can't be shown: main has what is left.
      if (asked && askedFile?.status === "open") branchId = asked;
      // A file only the branch has opens by path.
      const branchOnly =
        !fileId &&
        branchId !== null &&
        (askedFile ??
          (await convex.query(api.branches.fileAtPath, { branchId, path }))) !==
          null;
      if ((!fileId && !branchOnly) || (asked && !askedFile)) {
        toast.error(`"${path}" no longer exists.`);
        return;
      }
      // Load persisted tabs first so opening this file doesn't drop them.
      await useEditorStore.persist.rehydrate();
      await useWorkspaceStore.persist.rehydrate();
      await useEditorBranchStore.persist.rehydrate();
      const shown =
        useEditorBranchStore.getState().byProject[projectId] ?? null;
      const switches = (Boolean(thread) || picksBranch) && shown !== branchId;
      if (thread || picksBranch) {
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
      if (target) {
        const key = fileId ?? (branchId ? branchFileKey(branchId, path) : null);
        if (key) revealInEditor(key, target, { remounts: switches });
      }
      const inEditor = pathname?.startsWith(editorHref(projectId));
      if (!inEditor) router.push(editorHref(projectId, { thread }));
    },
    [convex, router, pathname],
  );
};
