import type { Text } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";

import {
  flushSave,
  getPendingContent,
  getQueuedSave,
  scheduleSave,
  type SaveFile,
} from "@/features/editor/lib/autosave";
import { applyToView } from "@/features/intellisense/lib/apply-edits";

import type { Id } from "../../../../convex/_generated/dataModel";
import { applyEdits, editsBetween, rebaseEdits, toLf } from "./edits";
import type { FileChange } from "./plan";
import { CannotEdit } from "./types";

export interface FileHandle {
  /** The key the editor saves the file under. */
  key: Id<"files">;
  /** Writes to where the preview's code comes from: main or its branch. */
  save: SaveFile;
  /** The editor that shows this very version of the file, if one does. */
  view: EditorView | null;
  /** The editor's unsaved text is of this version too, not of another branch. */
  sameVersion: boolean;
  /** The newest saved text; read again right before writing. */
  saved: () => string | null;
}

const changed = (path: string) =>
  new CannotEdit(
    `${path} was changed in the same place in the meantime. Select the element again.`,
  );

/**
 * Makes one change to a file the way typing it would: in the open editor when
 * there is one, on top of unsaved text when there is some, and with the text
 * it was made to, so the server merges in what others saved.
 */
export const writeChange = async (
  { path, before, after }: FileChange,
  { key, save, view, sameVersion, saved }: FileHandle,
) => {
  if (view) {
    const doc: Text = view.state.doc;
    if (doc.toString() === toLf(after)) return flushSave(key, save);
    const edits = rebaseEdits(
      toLf(before),
      doc.toString(),
      editsBetween(toLf(before), toLf(after)),
    );
    if (!edits || !applyToView(view, doc, edits)) throw changed(path);
    await flushSave(key, save);
    return;
  }
  // Unsaved text of another branch has to land there first.
  if (!sameVersion && getPendingContent(key) !== undefined) {
    await flushSave(key, save);
  }
  const current = saved();
  if (current === null) throw new CannotEdit(`${path} was deleted.`);
  const unsaved = sameVersion ? getPendingContent(key) : undefined;
  const base = unsaved ?? current;
  // A write that failed is still waiting to be sent.
  if (base === after) return flushSave(key, save);
  const edits = rebaseEdits(before, base, editsBetween(before, after));
  if (!edits) throw changed(path);
  const content = applyEdits(base, edits);
  if (unsaved === undefined) {
    await save({ id: key, content, base: current });
    return;
  }
  scheduleSave(key, content, save, getQueuedSave(key)?.base ?? current);
  await flushSave(key, save);
};
