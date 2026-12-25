import type { EditorView } from "@codemirror/view";

import type { Id } from "../../../../convex/_generated/dataModel";

interface OpenEditor {
  fileId: Id<"files">;
  /** `content` is what is about to be saved; null when saved by hand. */
  tidy: (content: string | null) => void;
}

const editors = new Map<EditorView, OpenEditor>();

/** An editor's own tidying of its text: see `tidyBeforeSave`. */
export const registerTidy = (view: EditorView, editor: OpenEditor) => {
  editors.set(view, editor);
  return () => void editors.delete(view);
};

/**
 * Applies the file's whitespace rules in the editor that has it open, right
 * before `content` is written. What changes is queued to be saved.
 */
export const tidyBeforeSave = (fileId: Id<"files">, content: string) => {
  for (const editor of editors.values()) {
    if (editor.fileId !== fileId) continue;
    editor.tidy(content);
    return;
  }
};

/** The same when saved by hand, which may also change the cursor's line. */
export const tidyByHand = (view: EditorView) => editors.get(view)?.tidy(null);
