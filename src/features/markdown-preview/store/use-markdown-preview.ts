import { create } from "zustand";

import type { Id } from "../../../../convex/_generated/dataModel";

type FileId = Id<"files">;

interface MarkdownPreviewStore {
  /** Files whose preview shows next to their source. */
  open: ReadonlySet<FileId>;
  toggle: (fileId: FileId) => void;
}

export const useMarkdownPreviewStore = create<MarkdownPreviewStore>((set) => ({
  open: new Set(),
  toggle: (fileId) =>
    set((state) => {
      const open = new Set(state.open);
      if (!open.delete(fileId)) open.add(fileId);
      return { open };
    }),
}));

export const useMarkdownPreviewOpen = (fileId: FileId) =>
  useMarkdownPreviewStore((store) => store.open.has(fileId));
