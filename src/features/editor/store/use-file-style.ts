import { create } from "zustand";

import type { Id } from "../../../../convex/_generated/dataModel";
import type { FileStyle } from "../lib/editorconfig";
import type { TidyRules } from "../lib/tidy";
import type { EditorPreferences } from "./use-editor-preferences";

const NOTHING: FileStyle = {};

interface FileStyleStore {
  /** By file; a file is missing until its .editorconfig files are read. */
  styles: Partial<Record<Id<"files">, FileStyle>>;
  setStyle: (fileId: Id<"files">, style: FileStyle) => void;
}

/** What the project's .editorconfig files say about the files open in it. */
export const useFileStyleStore = create<FileStyleStore>((set) => ({
  styles: {},
  setStyle: (fileId, style) =>
    set((state) =>
      JSON.stringify(state.styles[fileId]) === JSON.stringify(style)
        ? state
        : { styles: { ...state.styles, [fileId]: style } },
    ),
}));

/** A file's own rules; the preferences fill in what they leave out. */
export const useFileStyle = (fileId: Id<"files"> | null): FileStyle =>
  useFileStyleStore((store) => (fileId && store.styles[fileId]) || NOTHING);

/** Undefined while the project's own rules are on their way. */
export const getFileStyle = (fileId: Id<"files">) =>
  useFileStyleStore.getState().styles[fileId];

export interface Indent {
  useTabs: boolean;
  /** Columns of one indent. */
  size: number;
  /** Columns of a tab character. */
  tabWidth: number;
}

/** How a file is indented, by its .editorconfig or else the preference. */
export const indentOf = (
  { useTabs = false, indentSize, tabWidth }: FileStyle,
  tabSize: number,
): Indent => {
  const size = indentSize ?? tabWidth ?? tabSize;
  return { useTabs, size, tabWidth: tabWidth ?? size };
};

/** What saving does to a file's whitespace. */
export const tidyRulesOf = (
  style: FileStyle,
  {
    trimTrailingWhitespace,
    insertFinalNewline,
  }: Pick<EditorPreferences, "trimTrailingWhitespace" | "insertFinalNewline">,
  fileName: string,
): TidyRules => ({
  trimTrailingWhitespace:
    style.trimTrailingWhitespace ?? trimTrailingWhitespace,
  insertFinalNewline: style.insertFinalNewline ?? insertFinalNewline,
  // Asked for by the project, "trim" means every space.
  keepLineBreaks:
    style.trimTrailingWhitespace === undefined &&
    /\.(?:md|mdx|markdown)$/i.test(fileName),
});
