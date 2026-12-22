import {
  revealInEditor,
  type RevealTarget,
} from "@/features/editor/lib/editor-bridge";
import { useEditorStore } from "@/features/editor/store/use-editor-store";
import {
  useWorkspaceStore,
  type MainView,
} from "@/features/projects/components/workspace/use-workspace-store";

import type { Id } from "../../../../convex/_generated/dataModel";
import { useWorkbenchStore } from "../store/use-workbench-store";

/** Brings the files/search sidebar into view (the Files pane on mobile). */
export const showSidebar = (isDesktop: boolean) => {
  const workspace = useWorkspaceStore.getState();
  if (isDesktop) workspace.setShowFiles(true);
  else workspace.setMobilePane("files");
};

export const showMainView = (isDesktop: boolean, view: MainView) => {
  const workspace = useWorkspaceStore.getState();
  if (isDesktop) workspace.setMainView(view);
  else workspace.setMobilePane(view);
};

/**
 * Opens a file as the preview tab (or pinned), shows the code view and
 * focuses the editor, selecting `target` when given.
 */
export const openFileAt = (
  projectId: Id<"projects">,
  fileId: Id<"files">,
  {
    isDesktop,
    target,
    pinned,
  }: { isDesktop: boolean; target?: RevealTarget; pinned?: boolean },
) => {
  showMainView(isDesktop, "code");
  useEditorStore.getState().openFile(projectId, fileId, { pinned });
  revealInEditor(fileId, target);
};

export const isDesktopViewport = () =>
  window.matchMedia("(min-width: 768px)").matches;

/** Shows the explorer and expands it to `fileId` (a file or folder). */
export const revealInExplorer = (fileId: Id<"files">) => {
  showSidebar(isDesktopViewport());
  useWorkbenchStore.getState().requestReveal(fileId);
};
