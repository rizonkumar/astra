"use client";

import { createContext, useContext, type MouseEvent } from "react";

import type { Id } from "../../../../../convex/_generated/dataModel";
import type { FileEntry } from "../../../../../convex/lib/files";
import type { TreeFilter } from "./filter";
import type { FailedName } from "./name-input";
import type { TreeEntry } from "./selection";
import type { Marks } from "./use-marks";

export type EntryType = "file" | "folder";

export interface CreatingState {
  parentId: Id<"files"> | undefined;
  type: EntryType;
  /** The last try failed: the field is open again with that name. */
  failed?: FailedName;
}

/** What a selection needs to know to target "new file". */
export type SelectedEntry = Pick<
  FileEntry,
  "_id" | "type" | "parentId" | "name"
>;

/** Stable callbacks: rows read these without re-rendering on tree changes. */
export interface ExplorerActions {
  projectId: Id<"projects">;
  /** False for people who only view the project: nothing here changes it. */
  canEdit: boolean;
  setExpanded: (folderId: Id<"files">, open: boolean) => void;
  select: (item: SelectedEntry) => void;
  openFile: (fileId: Id<"files">, pinned?: boolean) => void;
  setRenamingId: (id: Id<"files"> | null) => void;
  startCreating: (type: EntryType, parentId: Id<"files"> | undefined) => void;
  finishCreating: (name: string | null) => void;
  /** Deletes at once, with an Undo; what is inside another entry goes with it. */
  removeEntries: (entries: readonly TreeEntry[]) => void;
  /** Asks for the folder to move to. */
  requestMove: (entries: readonly TreeEntry[]) => void;
  addToAgent: (entries: readonly TreeEntry[]) => void;
  moveInto: (
    fileIds: readonly Id<"files">[],
    parentId: Id<"files"> | undefined,
  ) => void;
  /**
   * Lets a press pick rows (with a modifier, or while picking) instead of
   * opening one. False when it is a plain press, which ends the selection.
   */
  pick: (event: MouseEvent, id: Id<"files">) => boolean;
  /** The rows selected along with `id`, top to bottom; null when it's alone. */
  groupOf: (id: Id<"files">) => TreeEntry[] | null;
  /** The rows selected together right now. */
  getMarks: () => Marks<Id<"files">>;
  /** Starts picking rows by pressing them, from this one. */
  startPicking: (id: Id<"files">) => void;
  clearMarks: () => void;
  /** Takes a row that went out of sight out of the selection. */
  dropMark: (id: Id<"files">) => void;
  uploadInto: (
    source: DataTransfer | FileList,
    parentId: Id<"files"> | undefined,
  ) => void;
}

/** Tree-wide state; read by nodes, which pass plain props to memoized rows. */
export interface ExplorerState {
  expanded: ReadonlySet<Id<"files">>;
  selectedId: Id<"files"> | null;
  /** Rows selected together; while there are any, only those show as selected. */
  marked: ReadonlySet<Id<"files">>;
  activeFileId: Id<"files"> | null;
  renamingId: Id<"files"> | null;
  creating: CreatingState | null;
  /** Paths the agent's latest run created or modified. */
  changedPaths: ReadonlySet<string>;
  /** Folders holding at least one of `changedPaths`. */
  changedFolders: ReadonlySet<string>;
  /** What shows while the tree is filtered by name; null when it isn't. */
  filter: TreeFilter | null;
  /** Others in the project, by the file they have open. */
  peopleByFile: ReadonlyMap<Id<"files">, string>;
}

export const ExplorerActionsContext = createContext<ExplorerActions | null>(
  null,
);
export const ExplorerStateContext = createContext<ExplorerState | null>(null);

const required = <T,>(value: T | null, name: string): T => {
  if (!value) throw new Error(`${name} must be used inside <FileExplorer>`);
  return value;
};

export const useExplorerActions = () =>
  required(useContext(ExplorerActionsContext), "useExplorerActions");

export const useExplorerState = () =>
  required(useContext(ExplorerStateContext), "useExplorerState");
