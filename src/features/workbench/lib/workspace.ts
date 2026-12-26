import {
  branchFileKey,
  useEditorBranchStore,
} from "@/features/branches/store/use-editor-branch";
import {
  revealInEditor,
  setFocusedEditorGroup,
  type RevealTarget,
} from "@/features/editor/lib/editor-bridge";
import {
  getTabState,
  useEditorStore,
  type GroupIndex,
} from "@/features/editor/store/use-editor-store";
import { takePlace } from "@/features/editor/store/use-place-history";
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

/** Back (-1) or forward (1) through the places the cursor has been. */
export const goToPlace = (
  projectId: Id<"projects">,
  isDesktop: boolean,
  direction: 1 | -1,
) => {
  const place = takePlace(projectId, direction);
  if (!place) return;
  const { fileId, branchId, line, column } = place;
  // In a split, a file only the other side has open is shown there.
  const { tabs, focusGroup } = useEditorStore.getState();
  const { groups, activeGroup } = getTabState(tabs, projectId);
  const other: GroupIndex = activeGroup === 0 ? 1 : 0;
  const isOpenIn = (group: GroupIndex) =>
    groups[group]?.openTabs.includes(fileId as Id<"files">) ?? false;
  if (!isOpenIn(activeGroup) && isOpenIn(other)) {
    focusGroup(projectId, other);
    setFocusedEditorGroup(other);
  }
  // A file only the branch has goes by its path, which its key ends with.
  const prefix = branchId && branchFileKey(branchId as Id<"branches">, "");
  const path =
    prefix && fileId.startsWith(prefix) ? fileId.slice(prefix.length) : "";
  openProjectFile(projectId, fileId as Id<"files">, path, {
    isDesktop,
    target: { line, column },
  });
};

export const isDesktopViewport = () =>
  window.matchMedia("(min-width: 768px)").matches;

/** Shows the explorer and expands it to `fileId` (a file or folder). */
export const revealInExplorer = (fileId: Id<"files">) => {
  showSidebar(isDesktopViewport());
  useWorkbenchStore.getState().requestReveal(fileId);
};
