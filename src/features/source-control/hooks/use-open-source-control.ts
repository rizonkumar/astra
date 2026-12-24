"use client";

import { usePathname, useRouter } from "next/navigation";

import { editorHref } from "@/features/agent/lib/routes";
import { useWorkspaceStore } from "@/features/projects/components/workspace/use-workspace-store";
import { useWorkbenchStore } from "@/features/workbench/store/use-workbench-store";

import type { Id } from "../../../../convex/_generated/dataModel";

/** Whether a project's Source control panel is on screen. */
export const isSourceControlShown = (projectId: Id<"projects">) =>
  document
    .querySelector(`[data-source-control="${projectId}"]`)
    ?.checkVisibility() ?? false;

/** Shows a project's Source control panel, from any page. */
export const useOpenSourceControl = () => {
  const router = useRouter();
  const pathname = usePathname();
  return (projectId: Id<"projects">) => {
    const workspace = useWorkspaceStore.getState();
    workspace.setZen(false);
    workspace.setShowFiles(true);
    const href = editorHref(projectId);
    const opening = pathname !== href;
    workspace.setMobilePane("files", opening ? projectId : undefined);
    useWorkbenchStore.getState().setSidebarView("sourceControl");
    if (opening) router.push(href);
  };
};
