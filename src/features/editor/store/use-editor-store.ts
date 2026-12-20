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

const HISTORY_LIMIT = 30;
const EMPTY_HISTORY: FileId[] = [];

/** Moves `fileId` to the front of `list`, capped at `HISTORY_LIMIT`. */
const pushFront = (list: FileId[], fileId: FileId) =>
  [fileId, ...list.filter((id) => id !== fileId)].slice(0, HISTORY_LIMIT);

const EMPTY_TABS: TabState = {
  openTabs: [],
  activeTabId: null,
  previewTabId: null,
};

interface EditorStore {
  tabs: Record<ProjectId, TabState>;
  /** Most recently focused files per project, newest first. */
  recentFiles: Record<ProjectId, FileId[]>;
  /** Closed tabs per project, newest first, for "Reopen closed tab". */
  closedTabs: Record<ProjectId, FileId[]>;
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
  reopenClosedTab: (projectId: ProjectId) => void;
  setSaveState: (fileId: FileId, state: SaveState) => void;
  setCursor: (cursor: CursorPosition | null) => void;
}

export const getTabState = (
  tabs: Record<ProjectId, TabState>,
  projectId: ProjectId,
) => tabs[projectId] ?? EMPTY_TABS;

export const getFileHistory = (
  history: Record<ProjectId, FileId[]>,
  projectId: ProjectId,
) => history[projectId] ?? EMPTY_HISTORY;

export const useEditorStore = create<EditorStore>()(
  persist(
    (set, get) => {
      /** Applies tab changes and records the newly active file as recent. */
      const update = (projectId: ProjectId, next: Partial<TabState>) =>
        set((store) => {
          const recent = getFileHistory(store.recentFiles, projectId);
          return {
            tabs: {
              ...store.tabs,
              [projectId]: { ...getTabState(store.tabs, projectId), ...next },
            },
            recentFiles: next.activeTabId
              ? {
                  ...store.recentFiles,
                  [projectId]: pushFront(recent, next.activeTabId),
                }
              : store.recentFiles,
          };
        });

      const rememberClosed = (projectId: ProjectId, fileIds: FileId[]) =>
        set((store) => ({
          closedTabs: {
            ...store.closedTabs,
            [projectId]: fileIds.reduceRight(
              pushFront,
              getFileHistory(store.closedTabs, projectId),
            ),
          },
        }));

      return {
        tabs: {},
        recentFiles: {},
        closedTabs: {},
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
          if (previewTabId === fileId)
            update(projectId, { previewTabId: null });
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
          rememberClosed(projectId, [fileId]);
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
          const { openTabs, previewTabId } = getTabState(get().tabs, projectId);
          rememberClosed(
            projectId,
            openTabs.filter((id) => id !== fileId),
          );
          update(projectId, {
            openTabs: [fileId],
            activeTabId: fileId,
            previewTabId: previewTabId === fileId ? fileId : null,
          });
        },

        closeAllTabs: (projectId) => {
          rememberClosed(
            projectId,
            getTabState(get().tabs, projectId).openTabs,
          );
          update(projectId, EMPTY_TABS);
        },

        reopenClosedTab: (projectId) => {
          const { openTabs } = getTabState(get().tabs, projectId);
          const [next, ...rest] = getFileHistory(
            get().closedTabs,
            projectId,
          ).filter((id) => !openTabs.includes(id));
          if (!next) return;
          set((store) => ({
            closedTabs: { ...store.closedTabs, [projectId]: rest },
          }));
          get().openFile(projectId, next, { pinned: true });
        },

        setSaveState: (fileId, state) =>
          set((store) => ({
            saveStates: { ...store.saveStates, [fileId]: state },
          })),

        setCursor: (cursor) => set({ cursor }),
      };
    },
    {
      name: "flint-editor-tabs",
      storage: createJSONStorage(() => localStorage),
      partialize: ({ tabs, recentFiles, closedTabs }) => ({
        tabs,
        recentFiles,
        closedTabs,
      }),
      skipHydration: true,
    },
  ),
);
