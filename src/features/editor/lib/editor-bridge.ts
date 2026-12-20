import type { EditorView } from "@codemirror/view";

import type { Id } from "../../../../convex/_generated/dataModel";
import type { EditorCommands } from "./editor-commands";

type FileId = Id<"files">;

/** A place to show in a file: a 1-based line, optionally a 0-based column span on it. */
export interface RevealTarget {
  line: number;
  column?: number;
  length?: number;
}

let active: {
  fileId: FileId;
  view: EditorView;
  commands: EditorCommands;
} | null = null;
/**
 * Reveals requested before the file's editor mounted (e.g. from search
 * results); `null` only focuses the editor.
 */
const pendingReveals = new Map<FileId, RevealTarget | null>();

/** Called by the mounted CodeMirror view; returns its unregister function. */
export const registerEditorView = (
  fileId: FileId,
  view: EditorView,
  commands: EditorCommands,
) => {
  active = { fileId, view, commands };
  if (pendingReveals.has(fileId)) {
    commands.reveal(view, pendingReveals.get(fileId) ?? null);
    pendingReveals.delete(fileId);
  }
  return () => {
    if (active?.view === view) active = null;
  };
};

export const getActiveEditorView = () => active?.view ?? null;

/** Runs an editor command on the active editor, if one is mounted. */
export const runEditorCommand = (
  command: Exclude<keyof EditorCommands, "reveal">,
) => {
  if (active) active.commands[command](active.view);
};

/**
 * Focuses `fileId`'s editor and selects `target` in it, now if the editor is
 * mounted or as soon as it mounts.
 */
export const revealInEditor = (
  fileId: FileId,
  target: RevealTarget | null = null,
) => {
  if (active?.fileId === fileId) {
    active.commands.reveal(active.view, target);
    return;
  }
  pendingReveals.set(fileId, target);
};
