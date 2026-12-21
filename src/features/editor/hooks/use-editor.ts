import { useMemo } from "react";

import type { Id } from "../../../../convex/_generated/dataModel";
import {
  getTabState,
  useEditorStore,
  type EditorGroup,
  type GroupIndex,
} from "../store/use-editor-store";

type FileId = Id<"files">;

const EMPTY_GROUP: EditorGroup = {
  openTabs: [],
  activeTabId: null,
  previewTabId: null,
  pinnedTabs: [],
};

/**
 * Tab state and tab actions bound to one project. `activeTabId` / `openTabs`
 * describe the focused group; `groups` lists every group.
 */
export const useEditor = (projectId: Id<"projects">) => {
  const tabState = useEditorStore((store) =>
    getTabState(store.tabs, projectId),
  );
  const actions = useMemo(() => {
    const store = useEditorStore.getState();
    return {
      openFile: (fileId: FileId, options?: { pinned?: boolean }) =>
        store.openFile(projectId, fileId, options),
      closeTab: (fileId: FileId) => store.closeTab(projectId, fileId),
      reopenClosedTab: () => store.reopenClosedTab(projectId),
      splitEditor: () => store.splitEditor(projectId),
      joinGroups: () => store.joinGroups(projectId),
    };
  }, [projectId]);

  return { ...tabState, ...actions };
};

/** Tab actions that target one editor group; stable per project and group. */
export const useGroupActions = (projectId: Id<"projects">, group: GroupIndex) =>
  useMemo(() => {
    const store = useEditorStore.getState();
    const options = { group };
    return {
      openFile: (fileId: FileId, pinned?: boolean) =>
        store.openFile(projectId, fileId, { ...options, pinned }),
      setActiveTab: (fileId: FileId) =>
        store.setActiveTab(projectId, fileId, options),
      keepTab: (fileId: FileId) => store.keepTab(projectId, fileId, options),
      togglePinnedTab: (fileId: FileId) =>
        store.togglePinnedTab(projectId, fileId, options),
      closeTab: (fileId: FileId) => store.closeTab(projectId, fileId, options),
      forgetFile: (fileId: FileId) => store.forgetFile(projectId, fileId),
      closeOtherTabs: (fileId: FileId) =>
        store.closeOtherTabs(projectId, fileId, options),
      closeAllTabs: () => store.closeAllTabs(projectId, options),
      closeTabsToRight: (fileId: FileId) =>
        store.closeTabsToRight(projectId, fileId, options),
      focus: () => store.focusGroup(projectId, group),
      reopenClosedTab: () => store.reopenClosedTab(projectId),
      splitEditor: () => store.splitEditor(projectId),
      joinGroups: () => store.joinGroups(projectId),
    };
  }, [projectId, group]);

export type GroupActions = ReturnType<typeof useGroupActions>;

/** One editor group's tabs and whether it has focus. */
export const useEditorGroup = (
  projectId: Id<"projects">,
  group: GroupIndex,
) => {
  const state = useEditorStore(
    (store) => getTabState(store.tabs, projectId).groups[group] ?? EMPTY_GROUP,
  );
  const isFocused = useEditorStore(
    (store) => getTabState(store.tabs, projectId).activeGroup === group,
  );
  return { ...state, isFocused };
};

export const useSaveState = (fileId: FileId | null) =>
  useEditorStore((store) => (fileId ? store.saveStates[fileId] : undefined));
