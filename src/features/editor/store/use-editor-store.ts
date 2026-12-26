import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import { followedStorage, takeOver } from "@/features/settings/lib/follow-tabs";

import type { Id } from "../../../../convex/_generated/dataModel";
import { forgetPlaces } from "./use-place-history";

type ProjectId = Id<"projects">;
type FileId = Id<"files">;

/** One editor group: a tab strip and the file it shows. */
export interface EditorGroup {
  openTabs: FileId[];
  activeTabId: FileId | null;
  /** The single italic "preview" tab that the next single-click replaces. */
  previewTabId: FileId | null;
  /** Pinned tabs sit first in the strip and survive "Close others/all". */
  pinnedTabs: FileId[];
}

/** Index of an editor group: 0 is the left group, 1 the split on the right. */
export type GroupIndex = 0 | 1;

export interface TabState {
  /** One group, or two when the editor is split. */
  groups: EditorGroup[];
  activeGroup: GroupIndex;
  /** The focused group's active file (kept in sync by the store). */
  activeTabId: FileId | null;
  /** Every open file across groups, focused group first, without repeats. */
  openTabs: FileId[];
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

export const EMPTY_GROUP: EditorGroup = {
  openTabs: [],
  activeTabId: null,
  previewTabId: null,
  pinnedTabs: [],
};

const derive = (groups: EditorGroup[], activeGroup: GroupIndex): TabState => {
  const focused = groups[activeGroup] ?? groups[0] ?? EMPTY_GROUP;
  const others = groups.filter((group) => group !== focused);
  return {
    groups,
    activeGroup,
    activeTabId: focused.activeTabId,
    openTabs: [
      ...new Set([focused, ...others].flatMap((group) => group.openTabs)),
    ],
  };
};

const EMPTY_TABS = derive([EMPTY_GROUP], 0);

/** Pinned tabs first, keeping each side's order. */
const orderTabs = (openTabs: FileId[], pinnedTabs: FileId[]) => [
  ...openTabs.filter((id) => pinnedTabs.includes(id)),
  ...openTabs.filter((id) => !pinnedTabs.includes(id)),
];

const openIn = (
  group: EditorGroup,
  fileId: FileId,
  pinned: boolean,
): EditorGroup => {
  const { openTabs, previewTabId } = group;
  if (openTabs.includes(fileId)) {
    return {
      ...group,
      activeTabId: fileId,
      previewTabId: pinned && previewTabId === fileId ? null : previewTabId,
    };
  }
  if (pinned) {
    return { ...group, openTabs: [...openTabs, fileId], activeTabId: fileId };
  }
  return {
    ...group,
    openTabs: previewTabId
      ? openTabs.map((id) => (id === previewTabId ? fileId : id))
      : [...openTabs, fileId],
    activeTabId: fileId,
    previewTabId: fileId,
  };
};

const closeIn = (group: EditorGroup, fileId: FileId): EditorGroup => {
  const index = group.openTabs.indexOf(fileId);
  if (index === -1) return group;
  const remaining = group.openTabs.filter((id) => id !== fileId);
  return {
    openTabs: remaining,
    activeTabId:
      group.activeTabId === fileId
        ? (remaining[Math.min(index, remaining.length - 1)] ?? null)
        : group.activeTabId,
    previewTabId: group.previewTabId === fileId ? null : group.previewTabId,
    pinnedTabs: group.pinnedTabs.filter((id) => id !== fileId),
  };
};

/**
 * `group` with `fileId`'s tab put before the one at `index` (the end by
 * default). Pinned tabs stay first, so the place it gets can differ.
 */
const placeIn = (
  group: EditorGroup,
  fileId: FileId,
  index = group.openTabs.length,
): EditorGroup => {
  const rest = group.openTabs.filter((id) => id !== fileId);
  const before = group.openTabs.slice(0, index).filter((id) => id !== fileId);
  const openTabs = [...before, fileId, ...rest.slice(before.length)];
  return { ...group, openTabs: orderTabs(openTabs, group.pinnedTabs) };
};

/** `target` with a tab that comes from `source`, active, as it was there. */
const receiveTab = (
  target: EditorGroup,
  source: EditorGroup,
  fileId: FileId,
  index?: number,
): EditorGroup => {
  const wasOpen = target.openTabs.includes(fileId);
  const isPreview =
    source.previewTabId === fileId &&
    (!wasOpen || target.previewTabId === fileId);
  let { previewTabId } = target;
  // A group has one preview tab: beside another, this one becomes a regular
  // tab, so the move closes nothing.
  if (isPreview) previewTabId ??= fileId;
  else if (previewTabId === fileId) previewTabId = null;
  const pinnedTabs =
    source.pinnedTabs.includes(fileId) && !target.pinnedTabs.includes(fileId)
      ? [...target.pinnedTabs, fileId]
      : target.pinnedTabs;
  return placeIn(
    { ...target, activeTabId: fileId, previewTabId, pinnedTabs },
    fileId,
    index,
  );
};

/** Where a tab goes: a group and the place there (the end when unset). */
export interface TabPlace {
  group: GroupIndex;
  /** Before the tab that is at this index now. */
  index?: number;
}

/**
 * Where dropping a tab at `index` of a strip really puts it, as an index into
 * the strip as it is now: pinned tabs keep to the front. Null when the tab is
 * from this strip and would stay where it is.
 */
export const dropPlace = (
  group: EditorGroup,
  fileId: FileId,
  isPinned: boolean,
  index: number,
  fromHere: boolean,
) => {
  const pinnedCount = group.openTabs.filter((id) =>
    group.pinnedTabs.includes(id),
  ).length;
  const place = isPinned
    ? Math.min(index, pinnedCount)
    : Math.max(index, pinnedCount);
  const current = group.openTabs.indexOf(fileId);
  return fromHere && (place === current || place === current + 1)
    ? null
    : place;
};

/**
 * One step left (-1) or right (1) for a tab: past its neighbour, or from the
 * edge into the other group. Null when it can't go further.
 */
export const stepTab = (
  group: EditorGroup,
  groupIndex: GroupIndex,
  groupCount: number,
  fileId: FileId,
  step: -1 | 1,
): TabPlace | null => {
  const { openTabs, pinnedTabs } = group;
  const current = openTabs.indexOf(fileId);
  if (current === -1) return null;
  const neighbour = openTabs[current + step];
  if (
    neighbour &&
    pinnedTabs.includes(neighbour) === pinnedTabs.includes(fileId)
  ) {
    return { group: groupIndex, index: step === 1 ? current + 2 : current - 1 };
  }
  if (groupCount < 2) return null;
  if (step === -1 && groupIndex === 1) return { group: 0 };
  if (step === 1 && groupIndex === 0) return { group: 1, index: 0 };
  return null;
};

/** Edits applied to a project's tab histories in the same update as its tabs. */
interface HistoryEdit {
  recent?: (history: FileId[]) => FileId[];
  closed?: (history: FileId[]) => FileId[];
}

interface GroupOptions {
  /** Defaults to the focused group. */
  group?: GroupIndex;
}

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
    options?: { pinned?: boolean } & GroupOptions,
  ) => void;
  /** Turns the preview tab into a regular one (double-click). */
  keepTab: (
    projectId: ProjectId,
    fileId: FileId,
    options?: GroupOptions,
  ) => void;
  togglePinnedTab: (
    projectId: ProjectId,
    fileId: FileId,
    options?: GroupOptions,
  ) => void;
  setActiveTab: (
    projectId: ProjectId,
    fileId: FileId,
    options?: GroupOptions,
  ) => void;
  focusGroup: (projectId: ProjectId, group: GroupIndex) => void;
  closeTab: (
    projectId: ProjectId,
    fileId: FileId,
    options?: GroupOptions,
  ) => void;
  closeOtherTabs: (
    projectId: ProjectId,
    fileId: FileId,
    options?: GroupOptions,
  ) => void;
  closeAllTabs: (projectId: ProjectId, options?: GroupOptions) => void;
  /** Closes the unpinned tabs after `fileId` in its group. */
  closeTabsToRight: (
    projectId: ProjectId,
    fileId: FileId,
    options?: GroupOptions,
  ) => void;
  reopenClosedTab: (projectId: ProjectId) => void;
  /** Closes a deleted file everywhere and drops it from tab history. */
  forgetFile: (projectId: ProjectId, fileId: FileId) => void;
  /**
   * Moves a tab within its group or to the other one, which it opens when
   * there is none yet. The only tab of an unsplit editor shows on both sides.
   */
  moveTab: (
    projectId: ProjectId,
    fileId: FileId,
    from: GroupIndex,
    to: TabPlace,
  ) => void;
  /** Opens the focused file in a second group on the right. */
  splitEditor: (projectId: ProjectId) => void;
  /** Folds the right group's tabs back into the left one. */
  joinGroups: (projectId: ProjectId) => void;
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

/** Shape persisted before editor groups existed. */
interface LegacyTabState {
  openTabs: FileId[];
  activeTabId: FileId | null;
  previewTabId: FileId | null;
}

const isLegacy = (value: unknown): value is LegacyTabState =>
  typeof value === "object" &&
  value !== null &&
  !("groups" in value) &&
  "openTabs" in value;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const idList = (value: unknown): FileId[] =>
  Array.isArray(value)
    ? value.filter((id): id is FileId => typeof id === "string")
    : [];

const idOrNull = (value: unknown): FileId | null =>
  typeof value === "string" ? (value as FileId) : null;

/** A group from storage with every field coerced to its type. */
const toGroup = (value: unknown): EditorGroup | null => {
  if (!isRecord(value) || !Array.isArray(value.openTabs)) return null;
  return {
    openTabs: idList(value.openTabs),
    activeTabId: idOrNull(value.activeTabId),
    previewTabId: idOrNull(value.previewTabId),
    pinnedTabs: idList(value.pinnedTabs),
  };
};

/** One project's tabs from storage, or null when it is unusable. */
const toTabState = (value: unknown): TabState | null => {
  if (!isRecord(value)) return null;
  if (isLegacy(value)) {
    const group = toGroup({ ...value, pinnedTabs: [] });
    return group && derive([group], 0);
  }
  if (!Array.isArray(value.groups)) return null;
  const groups = value.groups.slice(0, 2).map(toGroup);
  if (groups.length === 0 || groups.some((group) => group === null)) {
    return null;
  }
  return derive(groups as EditorGroup[], value.activeGroup === 1 ? 1 : 0);
};

/** A project-keyed record of values, keeping only the entries that convert. */
const keepValid = <T>(value: unknown, convert: (item: unknown) => T | null) =>
  Object.fromEntries(
    Object.entries(isRecord(value) ? value : {}).flatMap(([key, item]) => {
      const converted = convert(item);
      return converted === null ? [] : [[key, converted]];
    }),
  );

/** Upgrades and sanitizes what localStorage held, dropping unusable entries. */
export const migratePersisted = (persisted: unknown) => {
  const state = isRecord(persisted) ? persisted : {};
  const history = (item: unknown) =>
    Array.isArray(item) ? idList(item) : null;
  return {
    tabs: keepValid(state.tabs, toTabState),
    recentFiles: keepValid(state.recentFiles, history),
    closedTabs: keepValid(state.closedTabs, history),
  };
};

/** Where the open tabs are saved in localStorage. */
const TABS_KEY = "flint-editor-tabs";

export const useEditorStore = create<EditorStore>()(
  persist(
    (set, get) => {
      const groupIndex = (projectId: ProjectId, options?: GroupOptions) =>
        options?.group ?? getTabState(get().tabs, projectId).activeGroup;

      /**
       * Replaces the project's groups and re-derives the summary fields. An
       * emptied group closes (unless it is the last); focus falls back left.
       */
      const commit = (
        projectId: ProjectId,
        groups: EditorGroup[],
        activeGroup: GroupIndex,
        history: HistoryEdit = {},
      ) =>
        set((store) => {
          const focused = groups[activeGroup];
          const kept =
            groups.length > 1
              ? groups.filter((group) => group.openTabs.length > 0)
              : groups;
          const remaining = kept.length > 0 ? kept : [EMPTY_GROUP];
          const index: GroupIndex = remaining.indexOf(focused) === 1 ? 1 : 0;
          const next = derive(remaining, index);
          const recent = getFileHistory(store.recentFiles, projectId);
          const focusedRecent = next.activeTabId
            ? pushFront(recent, next.activeTabId)
            : recent;
          // One set() per action: tabs and both histories change together,
          // so subscribers render once and the persisted state is written once.
          const nextRecent = history.recent
            ? history.recent(focusedRecent)
            : focusedRecent;
          const closed = getFileHistory(store.closedTabs, projectId);
          return {
            tabs: { ...store.tabs, [projectId]: next },
            recentFiles:
              nextRecent === recent
                ? store.recentFiles
                : { ...store.recentFiles, [projectId]: nextRecent },
            closedTabs: history.closed
              ? { ...store.closedTabs, [projectId]: history.closed(closed) }
              : store.closedTabs,
          };
        });

      /** Applies `change` to one group and focuses it. */
      const updateGroup = (
        projectId: ProjectId,
        options: GroupOptions | undefined,
        change: (group: EditorGroup) => EditorGroup,
        history?: HistoryEdit,
      ) => {
        const { groups } = getTabState(get().tabs, projectId);
        const index = groupIndex(projectId, options);
        const target = groups[index] ?? groups[0];
        commit(
          projectId,
          groups.map((group) => (group === target ? change(group) : group)),
          groups[index] ? index : 0,
          history,
        );
      };

      /** Records `fileIds` (first = most recent) in the closed-tab history. */
      const remember = (fileIds: FileId[]): HistoryEdit => ({
        closed: (history) => fileIds.reduceRight(pushFront, history),
      });

      /** The group an action targets, as `updateGroup` resolves it. */
      const targetGroup = (projectId: ProjectId, options?: GroupOptions) => {
        const { groups } = getTabState(get().tabs, projectId);
        return groups[groupIndex(projectId, options)] ?? groups[0];
      };

      return {
        tabs: {},
        recentFiles: {},
        closedTabs: {},
        saveStates: {},
        cursor: null,

        openFile: (projectId, fileId, { pinned = false, group } = {}) =>
          updateGroup(projectId, { group }, (current) =>
            openIn(current, fileId, pinned),
          ),

        keepTab: (projectId, fileId, options) =>
          updateGroup(projectId, options, (group) =>
            group.previewTabId === fileId
              ? { ...group, previewTabId: null }
              : group,
          ),

        togglePinnedTab: (projectId, fileId, options) =>
          updateGroup(projectId, options, (group) => {
            const isPinned = group.pinnedTabs.includes(fileId);
            const pinnedTabs = isPinned
              ? group.pinnedTabs.filter((id) => id !== fileId)
              : [...group.pinnedTabs, fileId];
            return {
              ...group,
              pinnedTabs,
              openTabs: orderTabs(group.openTabs, pinnedTabs),
              previewTabId:
                group.previewTabId === fileId ? null : group.previewTabId,
            };
          }),

        setActiveTab: (projectId, fileId, options) =>
          updateGroup(projectId, options, (group) => ({
            ...group,
            activeTabId: fileId,
          })),

        focusGroup: (projectId, group) => {
          const state = getTabState(get().tabs, projectId);
          if (state.activeGroup === group || !state.groups[group]) return;
          commit(projectId, state.groups, group);
        },

        closeTab: (projectId, fileId, options) => {
          const { groups } = getTabState(get().tabs, projectId);
          if (
            !groups[groupIndex(projectId, options)]?.openTabs.includes(fileId)
          )
            return;
          updateGroup(
            projectId,
            options,
            (group) => closeIn(group, fileId),
            remember([fileId]),
          );
        },

        closeOtherTabs: (projectId, fileId, options) => {
          const current = targetGroup(projectId, options);
          if (!current.openTabs.includes(fileId)) return;
          const keep = (id: FileId) =>
            id === fileId || current.pinnedTabs.includes(id);
          updateGroup(
            projectId,
            options,
            (group) => ({
              ...group,
              openTabs: group.openTabs.filter(keep),
              activeTabId: fileId,
              previewTabId: group.previewTabId === fileId ? fileId : null,
            }),
            remember(current.openTabs.filter((id) => !keep(id))),
          );
        },

        closeTabsToRight: (projectId, fileId, options) => {
          const current = targetGroup(projectId, options);
          const index = current.openTabs.indexOf(fileId);
          if (index < 0) return;
          const closing = current.openTabs
            .slice(index + 1)
            .filter((id) => !current.pinnedTabs.includes(id));
          if (closing.length === 0) return;
          updateGroup(
            projectId,
            options,
            (group) => ({
              ...group,
              openTabs: group.openTabs.filter((id) => !closing.includes(id)),
              activeTabId:
                group.activeTabId && closing.includes(group.activeTabId)
                  ? fileId
                  : group.activeTabId,
              previewTabId:
                group.previewTabId && closing.includes(group.previewTabId)
                  ? null
                  : group.previewTabId,
            }),
            remember(closing),
          );
        },

        closeAllTabs: (projectId, options) => {
          const current = targetGroup(projectId, options);
          const pinned = current.openTabs.filter((id) =>
            current.pinnedTabs.includes(id),
          );
          updateGroup(
            projectId,
            options,
            (group) => ({
              ...group,
              openTabs: pinned,
              activeTabId:
                group.activeTabId && pinned.includes(group.activeTabId)
                  ? group.activeTabId
                  : (pinned[0] ?? null),
              previewTabId: null,
            }),
            remember(current.openTabs.filter((id) => !pinned.includes(id))),
          );
        },

        reopenClosedTab: (projectId) => {
          const { openTabs } = getTabState(get().tabs, projectId);
          const [next, ...rest] = getFileHistory(
            get().closedTabs,
            projectId,
          ).filter((id) => !openTabs.includes(id));
          if (!next) return;
          updateGroup(
            projectId,
            undefined,
            (group) => openIn(group, next, true),
            { closed: () => rest },
          );
        },

        forgetFile: (projectId, fileId) => {
          forgetPlaces(projectId, fileId);
          const { groups, activeGroup } = getTabState(get().tabs, projectId);
          const without = (history: FileId[]) =>
            history.filter((id) => id !== fileId);
          if (groups.some((group) => group.openTabs.includes(fileId))) {
            commit(
              projectId,
              groups.map((group) => closeIn(group, fileId)),
              activeGroup,
              { recent: without, closed: without },
            );
            return;
          }
          set((store) => ({
            closedTabs: {
              ...store.closedTabs,
              [projectId]: without(getFileHistory(store.closedTabs, projectId)),
            },
            recentFiles: {
              ...store.recentFiles,
              [projectId]: without(
                getFileHistory(store.recentFiles, projectId),
              ),
            },
          }));
        },

        moveTab: (projectId, fileId, from, to) => {
          const { groups } = getTabState(get().tabs, projectId);
          const source = groups[from];
          if (!source?.openTabs.includes(fileId)) return;
          if (from === to.group) {
            const moved = placeIn(source, fileId, to.index);
            commit(
              projectId,
              groups.map((group) => (group === source ? moved : group)),
              from,
            );
            return;
          }
          if (to.group > groups.length) return;
          const target = groups[to.group] ?? EMPTY_GROUP;
          const received = receiveTab(target, source, fileId, to.index);
          const stays = groups.length === 1 && source.openTabs.length === 1;
          const next: EditorGroup[] = [];
          next[from] = stays ? source : closeIn(source, fileId);
          next[to.group] = received;
          commit(projectId, next, to.group);
        },

        splitEditor: (projectId) => {
          const { groups, activeTabId } = getTabState(get().tabs, projectId);
          if (!activeTabId) return;
          if (groups.length > 1) {
            commit(
              projectId,
              groups.map((group, index) =>
                index === 1 ? openIn(group, activeTabId, true) : group,
              ),
              1,
            );
            return;
          }
          commit(
            projectId,
            [groups[0], openIn(EMPTY_GROUP, activeTabId, true)],
            1,
          );
        },

        joinGroups: (projectId) => {
          const { groups, activeTabId } = getTabState(get().tabs, projectId);
          if (groups.length < 2) return;
          const merged = groups.slice(1).reduce((left, right) => {
            const pinnedTabs = [
              ...new Set([...left.pinnedTabs, ...right.pinnedTabs]),
            ];
            const openTabs = [
              ...new Set([...left.openTabs, ...right.openTabs]),
            ];
            return {
              ...left,
              pinnedTabs,
              openTabs: orderTabs(openTabs, pinnedTabs),
            };
          }, groups[0]);
          commit(projectId, [{ ...merged, activeTabId }], 0);
        },

        setSaveState: (fileId, state) =>
          set((store) => ({
            saveStates: { ...store.saveStates, [fileId]: state },
          })),

        setCursor: (cursor) => set({ cursor }),
      };
    },
    {
      name: TABS_KEY,
      version: 1,
      storage: createJSONStorage(followedStorage),
      partialize: ({ tabs, recentFiles, closedTabs }) => ({
        tabs,
        recentFiles,
        closedTabs,
      }),
      migrate: (persisted) => migratePersisted(persisted),
      skipHydration: true,
    },
  ),
);

/**
 * Takes over what other tabs of the browser save about other projects. Without
 * it, this tab's next save would put those back to how it found them. The
 * project open here keeps its own tabs, also when it is open twice.
 */
export const followOtherProjects = (projectId: ProjectId) => {
  const onStorage = ({ key, newValue }: StorageEvent) => {
    if (key !== TABS_KEY || !newValue) return;
    let saved: ReturnType<typeof migratePersisted>;
    try {
      saved = migratePersisted(
        (JSON.parse(newValue) as { state?: unknown }).state,
      );
    } catch {
      return;
    }
    const store = useEditorStore.getState();
    const others = <T>(record: Record<string, T>) =>
      Object.entries(record).filter(([id]) => id !== projectId);
    const take = <T>(mine: Record<ProjectId, T>, theirs: Record<string, T>) =>
      Object.fromEntries([
        ...others(theirs),
        ...(projectId in mine ? [[projectId, mine[projectId]]] : []),
      ]) as Record<ProjectId, T>;
    const { tabs, recentFiles, closedTabs } = store;
    // Each tab puts its own project last, so the order says nothing.
    const sorted = <T>(record: Record<string, T>) =>
      others(record).toSorted(([a], [b]) => (a < b ? -1 : 1));
    const text = (kept: typeof saved) =>
      JSON.stringify([
        sorted(kept.tabs),
        sorted(kept.recentFiles),
        sorted(kept.closedTabs),
      ]);
    if (text(store) === text(saved)) return;
    takeOver(() =>
      useEditorStore.setState({
        tabs: take(tabs, saved.tabs),
        recentFiles: take(recentFiles, saved.recentFiles),
        closedTabs: take(closedTabs, saved.closedTabs),
      }),
    );
  };
  window.addEventListener("storage", onStorage);
  return () => window.removeEventListener("storage", onStorage);
};
