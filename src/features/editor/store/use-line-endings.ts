import { create } from "zustand";

import type { LineEnding } from "@/lib/line-endings";

import type { Id } from "../../../../convex/_generated/dataModel";

/** Converts the editor's text; `save` on one editor of the file only. */
type Convert = (to: "LF" | "CRLF", save: boolean) => void;

interface LineEndingsStore {
  /** Line endings of each open file's text, as the editor will save it. */
  endings: Partial<Record<Id<"files">, LineEnding | null>>;
  setEnding: (fileId: Id<"files">, ending: LineEnding | null) => void;
}

/** What the status bar shows for each open file's end-of-line sequence. */
export const useLineEndings = create<LineEndingsStore>((set) => ({
  endings: {},
  setEnding: (fileId, ending) =>
    set((state) =>
      state.endings[fileId] === ending
        ? state
        : { endings: { ...state.endings, [fileId]: ending } },
    ),
}));

/** Each mounted editor's "convert line endings", by file. */
const converters = new Map<Id<"files">, Set<Convert>>();

export const registerLineEndingConverter = (
  fileId: Id<"files">,
  convert: Convert,
) => {
  const set = converters.get(fileId) ?? new Set();
  set.add(convert);
  converters.set(fileId, set);
  return () => {
    set.delete(convert);
    if (set.size === 0) converters.delete(fileId);
  };
};

/**
 * Converts an open file's line endings through its editor, saved like any
 * edit. Returns false when no editor has the file open.
 */
export const convertLineEndingsOf = (
  fileId: Id<"files">,
  to: "LF" | "CRLF",
) => {
  const editors = [...(converters.get(fileId) ?? [])];
  editors.forEach((convert, index) => convert(to, index === 0));
  return editors.length > 0;
};
