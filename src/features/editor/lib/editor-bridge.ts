import { EditorSelection } from "@codemirror/state";
import { EditorView } from "@codemirror/view";

import type { Id } from "../../../../convex/_generated/dataModel";

type FileId = Id<"files">;

/** A place to show in a file: a 1-based line, optionally a 0-based column span on it. */
export interface RevealTarget {
  line: number;
  column?: number;
  length?: number;
}

let active: { fileId: FileId; view: EditorView } | null = null;
/**
 * Reveals requested before the file's editor mounted (e.g. from search
 * results); `null` only focuses the editor.
 */
const pendingReveals = new Map<FileId, RevealTarget | null>();

const applyReveal = (view: EditorView, target: RevealTarget | null) => {
  if (!target) {
    view.focus();
    return;
  }
  const { line, column = 0, length = 0 } = target;
  const { doc } = view.state;
  const lineInfo = doc.line(Math.min(Math.max(1, line), doc.lines));
  const from = Math.min(lineInfo.from + column, lineInfo.to);
  const to = Math.min(from + length, lineInfo.to);
  view.dispatch({
    selection: EditorSelection.single(from, to),
    effects: EditorView.scrollIntoView(from, { y: "center" }),
  });
  view.focus();
};

/** Called by the mounted CodeMirror view; returns its unregister function. */
export const registerEditorView = (fileId: FileId, view: EditorView) => {
  active = { fileId, view };
  if (pendingReveals.has(fileId)) {
    applyReveal(view, pendingReveals.get(fileId) ?? null);
    pendingReveals.delete(fileId);
  }
  return () => {
    if (active?.view === view) active = null;
  };
};

export const getActiveEditorView = () => active?.view ?? null;

/**
 * Focuses `fileId`'s editor and selects `target` in it, now if the editor is
 * mounted or as soon as it mounts.
 */
export const revealInEditor = (
  fileId: FileId,
  target: RevealTarget | null = null,
) => {
  if (active?.fileId === fileId) {
    applyReveal(active.view, target);
    return;
  }
  pendingReveals.set(fileId, target);
};
