import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import { useEditorBranchStore } from "@/features/branches/store/use-editor-branch";
import { safeLocalStorage } from "@/features/settings/lib/safe-storage";

import type { Id } from "../../../../convex/_generated/dataModel";
import {
  readBookmarks,
  sameBookmarks,
  type Bookmark,
  type FileBookmarks,
} from "../lib/bookmarks";

export const BOOKMARKS_KEY = "flint-bookmarks";
const MAIN = "main";
/** Copies kept per project; the branch marked longest ago goes first. */
const MAX_COPIES = 20;

/** Main's marks and each branch's: a line is somewhere else in each of them. */
type Copies = Record<string, FileBookmarks>;

interface BookmarksStore {
  byProject: Record<string, Copies>;
  /** Paths of the files with marks, by file; known while the IDE is open. */
  paths: ReadonlyMap<string, string>;
  setPaths: (paths: ReadonlyMap<string, string>) => void;
  setFile: (
    projectId: Id<"projects">,
    branchId: Id<"branches"> | null,
    fileId: string,
    marks: Bookmark[],
  ) => void;
  setFiles: (
    projectId: Id<"projects">,
    branchId: Id<"branches"> | null,
    files: FileBookmarks,
  ) => void;
}

const NONE: FileBookmarks = {};

const withFiles = (
  { byProject }: Pick<BookmarksStore, "byProject">,
  projectId: string,
  branchId: string | null,
  files: FileBookmarks,
) => {
  const copy = branchId ?? MAIN;
  const others = Object.entries(byProject[projectId] ?? {}).filter(
    ([key]) => key !== copy,
  );
  const copies: Copies = Object.fromEntries(others);
  if (Object.keys(files).length > 0) copies[copy] = files;
  const branches = Object.keys(copies).filter((key) => key !== MAIN);
  for (const key of branches.slice(0, -MAX_COPIES)) delete copies[key];

  const next = { ...byProject, [projectId]: copies };
  if (Object.keys(copies).length === 0) delete next[projectId];
  return { byProject: next };
};

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const mapObject = <T>(value: unknown, read: (item: unknown) => T | null) => {
  const result: Record<string, T> = {};
  if (!isObject(value)) return result;
  for (const [key, item] of Object.entries(value)) {
    const kept = read(item);
    if (kept) result[key] = kept;
  }
  return result;
};

/** What the browser kept, as far as it can be read. */
export const readSaved = (saved: unknown): Record<string, Copies> =>
  mapObject(isObject(saved) ? saved.byProject : null, (copies) =>
    mapObject(copies, (files) =>
      mapObject(files, (marks) => {
        const read = readBookmarks(marks);
        return read.length > 0 ? read : null;
      }),
    ),
  );

/**
 * The lines this person marked, kept in this browser per project. An editor
 * keeps its own marks while it is open and writes them here.
 */
export const useBookmarksStore = create<BookmarksStore>()(
  persist(
    (set) => ({
      byProject: {},
      paths: new Map(),
      setPaths: (paths) =>
        set((store) => (store.paths === paths ? store : { paths })),
      setFile: (projectId, branchId, fileId, marks) =>
        set((store) => {
          const files = getBookmarks(store, projectId, branchId);
          if (sameBookmarks(files[fileId] ?? [], marks)) return store;
          const next = { ...files, [fileId]: marks };
          if (marks.length === 0) delete next[fileId];
          return withFiles(store, projectId, branchId, next);
        }),
      setFiles: (projectId, branchId, files) =>
        set((store) => withFiles(store, projectId, branchId, files)),
    }),
    {
      name: BOOKMARKS_KEY,
      storage: createJSONStorage(() => safeLocalStorage()),
      // Rehydrated with the editor's stores (see ProjectIdLayout).
      skipHydration: true,
      partialize: ({ byProject }) => ({ byProject }),
      merge: (saved, current) => ({ ...current, byProject: readSaved(saved) }),
    },
  ),
);

export const getBookmarks = (
  { byProject }: Pick<BookmarksStore, "byProject">,
  projectId: string,
  branchId: string | null,
): FileBookmarks => byProject[projectId]?.[branchId ?? MAIN] ?? NONE;

/** The branch whose marks show now: the one the editor views, or main. */
export const viewedBranch = (projectId: string) =>
  useEditorBranchStore.getState().byProject[projectId] ?? null;

/** Write the open editors' marks that haven't been written yet. */
const waiting = new Set<() => void>();

export const onFlushBookmarks = (flush: () => void) => {
  waiting.add(flush);
  return () => {
    waiting.delete(flush);
  };
};

export const flushBookmarks = () => waiting.forEach((flush) => flush());

/** The project's marks now, with what was typed just before. */
export const currentBookmarks = (projectId: string) => {
  flushBookmarks();
  return getBookmarks(
    useBookmarksStore.getState(),
    projectId,
    viewedBranch(projectId),
  );
};
