import { useEffect } from "react";
import { create } from "zustand";

import type { Id } from "../../../../convex/_generated/dataModel";
import { opensByDefault, viewKindOf } from "../lib/kinds";

type FileId = Id<"files">;

interface FileViewStore {
  /** Files whose view was switched from what their type starts with. */
  switched: ReadonlySet<FileId>;
  toggle: (fileId: FileId) => void;
}

export const useFileViewStore = create<FileViewStore>((set) => ({
  switched: new Set(),
  toggle: (fileId) =>
    set((state) => {
      const switched = new Set(state.switched);
      if (!switched.delete(fileId)) switched.add(fileId);
      return { switched };
    }),
}));

const isOpen = (
  { switched }: Pick<FileViewStore, "switched">,
  fileId: FileId,
  name: string,
) => opensByDefault(viewKindOf(name)) !== switched.has(fileId);

/** Whether the file's preview, picture, table or tree shows. */
export const useFileViewOpen = (fileId: FileId, name: string) =>
  useFileViewStore((store) => isOpen(store, fileId, name));

/** Shows the file's preview, picture, table or tree, or its source alone. */
export const setFileView = (fileId: FileId, name: string, open: boolean) => {
  const store = useFileViewStore.getState();
  if (isOpen(store, fileId, name) !== open) store.toggle(fileId);
};

/** Names of the files on screen, for commands that depend on the type. */
const shownNames = new Map<FileId, string>();

export const useShownFile = (fileId: FileId, name: string | undefined) =>
  useEffect(() => {
    if (!name) return;
    shownNames.set(fileId, name);
    return () => {
      shownNames.delete(fileId);
    };
  }, [fileId, name]);

/** Whether a file on screen has a preview, picture, table or tree to switch. */
export const hasFileView = (fileId: FileId | null) => {
  const name = fileId && shownNames.get(fileId);
  return Boolean(name && viewKindOf(name));
};
