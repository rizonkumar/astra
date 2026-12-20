"use client";

import { useMutation, useQuery } from "convex/react";
import { usePathname, useRouter } from "next/navigation";
import { useCallback } from "react";
import { toast } from "sonner";

import { useEditorStore } from "@/features/editor/store/use-editor-store";
import { useIsDesktop } from "@/features/projects/components/workspace/use-is-desktop";
import { useWorkspaceStore } from "@/features/projects/components/workspace/use-workspace-store";
import { openFileAt } from "@/features/workbench/lib/workspace";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { FLINT_RULES_PATH } from "../../../../convex/lib/rules";

/** Rule files the agent reads on its next run (empty when none). */
export const useProjectRules = (projectId: Id<"projects">) =>
  useQuery(api.conversations.projectRules, { projectId });

/**
 * Opens a project file in the editor: in place inside the IDE, otherwise by
 * switching to the Editor layout.
 */
export const useOpenProjectFile = (projectId: Id<"projects">) => {
  const router = useRouter();
  const pathname = usePathname();
  const isDesktop = useIsDesktop();
  const inEditor = pathname.startsWith(`/projects/${projectId}`);

  return useCallback(
    async (fileId: Id<"files">) => {
      if (inEditor) {
        openFileAt(projectId, fileId, {
          isDesktop: isDesktop ?? true,
          pinned: true,
        });
        return;
      }
      // Load persisted tabs first so opening this file doesn't drop them.
      await useEditorStore.persist.rehydrate();
      await useWorkspaceStore.persist.rehydrate();
      useEditorStore.getState().openFile(projectId, fileId, { pinned: true });
      useWorkspaceStore.getState().setMainView("code");
      useWorkspaceStore.getState().setMobilePane("code");
      router.push(`/projects/${projectId}`);
    },
    [inEditor, isDesktop, projectId, router],
  );
};

/**
 * "Create rules file" quick action: creates `.flint/rules.md` from a starter
 * template (or finds the existing one) and opens it in the editor.
 */
export const useCreateRulesFile = (projectId: Id<"projects">) => {
  const createRulesFile = useMutation(api.conversations.createRulesFile);
  const openFile = useOpenProjectFile(projectId);

  return useCallback(async () => {
    try {
      await openFile(await createRulesFile({ projectId }));
    } catch {
      toast.error(`Couldn't create ${FLINT_RULES_PATH}.`);
    }
  }, [createRulesFile, openFile, projectId]);
};
