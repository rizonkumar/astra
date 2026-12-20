"use client";

import { createContext, useContext } from "react";

import type { Id } from "../../../../../convex/_generated/dataModel";
import type { FileEntry } from "../../../../../convex/lib/files";

export type EntryType = "file" | "folder";

export interface CreatingState {
  parentId: Id<"files"> | undefined;
  type: EntryType;
}

export interface ExplorerContextValue {
  projectId: Id<"projects">;
  expanded: ReadonlySet<Id<"files">>;
  setExpanded: (folderId: Id<"files">, open: boolean) => void;
  selectedId: Id<"files"> | null;
  select: (item: FileEntry) => void;
  renamingId: Id<"files"> | null;
  setRenamingId: (id: Id<"files"> | null) => void;
  creating: CreatingState | null;
  startCreating: (type: EntryType, parentId: Id<"files"> | undefined) => void;
  finishCreating: (name: string | null) => void;
  requestDelete: (item: FileEntry) => void;
  moveInto: (fileId: Id<"files">, parentId: Id<"files"> | undefined) => void;
  uploadInto: (
    dataTransfer: DataTransfer,
    parentId: Id<"files"> | undefined,
  ) => void;
}

export const ExplorerContext = createContext<ExplorerContextValue | null>(null);

export const useExplorer = () => {
  const context = useContext(ExplorerContext);
  if (!context) {
    throw new Error("useExplorer must be used inside <FileExplorer>");
  }
  return context;
};
