import {
  branchFileKey,
  useEditorBranchStore,
} from "@/features/branches/store/use-editor-branch";
import {
  revealInEditor,
  setFocusedEditorGroup,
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

/**
 * As `openFileAt`, for a file as the editor's branch has it: one that only
 * the branch has opens by its path, in place of the active tab.
 */
export const openProjectFile = (
  projectId: Id<"projects">,
  fileId: Id<"files">,
  path: string,
  options: { isDesktop: boolean; target?: RevealTarget },
) => {
  const { byProject, openPath } = useEditorBranchStore.getState();
  const branchId = byProject[projectId];
  if (branchId && fileId === branchFileKey(branchId, path)) {
    showMainView(options.isDesktop, "code");
    // It opens in the first group, whichever has the focus now.
    useEditorStore.getState().focusGroup(projectId, 0);
    setFocusedEditorGroup(0);
    openPath(projectId, path);
    revealInEditor(fileId, options.target);
    return;
  }
  openPath(projectId, null);
  openFileAt(projectId, fileId, options);
};

export const isDesktopViewport = () =>
  window.matchMedia("(min-width: 768px)").matches;

/** Shows the explorer and expands it to `fileId` (a file or folder). */
export const revealInExplorer = (fileId: Id<"files">) => {
  showSidebar(isDesktopViewport());
  useWorkbenchStore.getState().requestReveal(fileId);
};
