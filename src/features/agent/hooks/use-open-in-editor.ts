"use client";

import { useConvex } from "convex/react";
import { useRouter } from "next/navigation";
import { useCallback } from "react";
import { toast } from "sonner";

import { useEditorStore } from "@/features/editor/store/use-editor-store";
import { useWorkspaceStore } from "@/features/projects/components/workspace/use-workspace-store";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { editorHref } from "../lib/routes";

/**
 * Opens a project path in the Editor layout: pins it as the active tab (via
 * the editor store's public API) and navigates to the IDE.
 */
export const useOpenInEditor = () => {
  const convex = useConvex();
  const router = useRouter();

  return useCallback(
    async (
      projectId: Id<"projects">,
      path: string,
      thread?: Id<"conversations">,
    ) => {
      const fileId = await convex.query(api.checkpoints.findFile, {
        projectId,
        path,
      });
      if (!fileId) {
        toast.error(`"${path}" no longer exists.`);
        return;
      }
      // Load persisted tabs first so opening this file doesn't drop them.
      await useEditorStore.persist.rehydrate();
      await useWorkspaceStore.persist.rehydrate();
      useEditorStore.getState().openFile(projectId, fileId, { pinned: true });
      useWorkspaceStore.getState().setMainView("code");
      useWorkspaceStore.getState().setMobilePane("code");
      router.push(editorHref(projectId, { thread }));
    },
    [convex, router],
  );
};
