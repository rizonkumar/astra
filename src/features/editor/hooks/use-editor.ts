import { useMemo } from "react";

import type { Id } from "../../../../convex/_generated/dataModel";
import { getTabState, useEditorStore } from "../store/use-editor-store";

/** Tab state and tab actions bound to one project. */
export const useEditor = (projectId: Id<"projects">) => {
  const tabState = useEditorStore((store) =>
    getTabState(store.tabs, projectId),
  );
  const actions = useMemo(() => {
    const store = useEditorStore.getState();
    return {
      openFile: (fileId: Id<"files">, options?: { pinned?: boolean }) =>
        store.openFile(projectId, fileId, options),
      pinTab: (fileId: Id<"files">) => store.pinTab(projectId, fileId),
      setActiveTab: (fileId: Id<"files">) =>
        store.setActiveTab(projectId, fileId),
      closeTab: (fileId: Id<"files">) => store.closeTab(projectId, fileId),
      closeOtherTabs: (fileId: Id<"files">) =>
        store.closeOtherTabs(projectId, fileId),
      closeAllTabs: () => store.closeAllTabs(projectId),
      reopenClosedTab: () => store.reopenClosedTab(projectId),
    };
  }, [projectId]);

  return { ...tabState, ...actions };
};

export const useSaveState = (fileId: Id<"files"> | null) =>
  useEditorStore((store) => (fileId ? store.saveStates[fileId] : undefined));
