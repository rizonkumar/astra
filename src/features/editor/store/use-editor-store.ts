import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import type { Id } from "../../../../convex/_generated/dataModel";

type ProjectId = Id<"projects">;
type FileId = Id<"files">;

export interface TabState {
  openTabs: FileId[];
  activeTabId: FileId | null;
  /** The single italic "preview" tab that the next single-click replaces. */
  previewTabId: FileId | null;
}

export type SaveState = "saved" | "dirty" | "saving" | "error";

export interface CursorPosition {
  line: number;
  column: number;
  selected: number;
}

const EMPTY_TABS: TabState = {
  openTabs: [],
  activeTabId: null,
  previewTabId: null,
};

interface EditorStore {
  tabs: Record<ProjectId, TabState>;
  saveStates: Record<FileId, SaveState>;
  cursor: CursorPosition | null;
  openFile: (
    projectId: ProjectId,
    fileId: FileId,
    options?: { pinned?: boolean },
  ) => void;
  pinTab: (projectId: ProjectId, fileId: FileId) => void;
  setActiveTab: (projectId: ProjectId, fileId: FileId) => void;
  closeTab: (projectId: ProjectId, fileId: FileId) => void;
  closeOtherTabs: (projectId: ProjectId, fileId: FileId) => void;
  closeAllTabs: (projectId: ProjectId) => void;
  setSaveState: (fileId: FileId, state: SaveState) => void;
  setCursor: (cursor: CursorPosition | null) => void;
}

export const getTabState = (
  tabs: Record<ProjectId, TabState>,
  projectId: ProjectId,
) => tabs[projectId] ?? EMPTY_TABS;

export const useEditorStore = create<EditorStore>()(
  persist(
    (set, get) => {
      const update = (projectId: ProjectId, next: Partial<TabState>) =>
        set((store) => ({
          tabs: {
            ...store.tabs,
            [projectId]: { ...getTabState(store.tabs, projectId), ...next },
          },
        }));

      return {
        tabs: {},
        saveStates: {},
        cursor: null,

        openFile: (projectId, fileId, { pinned = false } = {}) => {
          const { openTabs, previewTabId } = getTabState(get().tabs, projectId);

          if (openTabs.includes(fileId)) {
            update(projectId, {
              activeTabId: fileId,
              previewTabId:
                pinned && previewTabId === fileId ? null : previewTabId,
            });
            return;
          }

          if (pinned) {
            update(projectId, {
              openTabs: [...openTabs, fileId],
              activeTabId: fileId,
            });
            return;
          }

          update(projectId, {
            openTabs: previewTabId
              ? openTabs.map((id) => (id === previewTabId ? fileId : id))
              : [...openTabs, fileId],
            activeTabId: fileId,
            previewTabId: fileId,
          });
        },

        pinTab: (projectId, fileId) => {
          const { previewTabId } = getTabState(get().tabs, projectId);
          if (previewTabId === fileId) update(projectId, { previewTabId: null });
        },

        setActiveTab: (projectId, fileId) =>
          update(projectId, { activeTabId: fileId }),

        closeTab: (projectId, fileId) => {
          const { openTabs, activeTabId, previewTabId } = getTabState(
            get().tabs,
            projectId,
          );
          const index = openTabs.indexOf(fileId);
          if (index === -1) return;

          const remaining = openTabs.filter((id) => id !== fileId);
          update(projectId, {
            openTabs: remaining,
            activeTabId:
              activeTabId === fileId
                ? (remaining[Math.min(index, remaining.length - 1)] ?? null)
                : activeTabId,
            previewTabId: previewTabId === fileId ? null : previewTabId,
          });
        },

        closeOtherTabs: (projectId, fileId) => {
          const { previewTabId } = getTabState(get().tabs, projectId);
          update(projectId, {
            openTabs: [fileId],
            activeTabId: fileId,
            previewTabId: previewTabId === fileId ? fileId : null,
          });
        },

        closeAllTabs: (projectId) => update(projectId, EMPTY_TABS),

        setSaveState: (fileId, state) =>
          set((store) => ({
            saveStates: { ...store.saveStates, [fileId]: state },
          })),

        setCursor: (cursor) => set({ cursor }),
      };
    },
    {
      name: "vela-editor-tabs",
      storage: createJSONStorage(() => localStorage),
      partialize: (store) => ({ tabs: store.tabs }),
      skipHydration: true,
    },
  ),
);
