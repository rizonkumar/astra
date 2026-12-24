import type { EditorView } from "@codemirror/view";

import type { Id } from "../../../../convex/_generated/dataModel";
import type { GroupIndex } from "../store/use-editor-store";
import type { EditorCommands, OutlineItem } from "./editor-commands";

type FileId = Id<"files">;

/** A place to show in a file: a 1-based line, optionally a 0-based column span on it. */
export interface RevealTarget {
  line: number;
  column?: number;
  length?: number;
  /** What was on that line and after it, to find it again if it moved. */
  lines?: string[];
}

interface MountedEditor {
  fileId: FileId;
  view: EditorView;
  commands: EditorCommands;
}

/** The mounted CodeMirror view of each editor group. */
const mounted = new Map<GroupIndex, MountedEditor>();
let focusedGroup: GroupIndex = 0;
/**
 * Reveals requested before the file's editor mounted (e.g. from search
 * results); `null` only focuses the editor.
 */
const pendingReveals = new Map<FileId, RevealTarget | null>();

const active = () => mounted.get(focusedGroup) ?? mounted.get(0) ?? null;

/** Called by a mounted CodeMirror view; returns its unregister function. */
export const registerEditorView = (
  group: GroupIndex,
  fileId: FileId,
  view: EditorView,
  commands: EditorCommands,
) => {
  const entry = { fileId, view, commands };
  mounted.set(group, entry);
  if (pendingReveals.has(fileId)) {
    const target = pendingReveals.get(fileId) ?? null;
    commands.reveal(view, target);
    // Dropped after this commit, not now: React's development double mount
    // destroys the first view at once and the second must reveal too.
    setTimeout(() => {
      if (pendingReveals.get(fileId) === target) pendingReveals.delete(fileId);
    }, 0);
  }
  return () => {
    if (mounted.get(group) === entry) mounted.delete(group);
  };
};

/** Other mounted views of `fileId` (the same file open in both groups). */
export const getPeerViews = (fileId: FileId, view: EditorView) =>
  [...mounted.values()].flatMap((editor) =>
    editor.fileId === fileId && editor.view !== view ? [editor.view] : [],
  );

/** Texts kept for editors that are about to be made again elsewhere. */
const carried = new Map<FileId, string>();

/** Keeps the text of the mounted editors whose file `isOnlyCopy` picks. */
export const carryEditorTexts = (isOnlyCopy: (fileId: FileId) => boolean) => {
  for (const { fileId, view } of mounted.values()) {
    if (isOnlyCopy(fileId)) carried.set(fileId, view.state.doc.toString());
  }
};

/** The text carried over for a new editor of `fileId` (`\n` line breaks). */
export const takeCarriedText = (fileId: FileId) => {
  const text = carried.get(fileId);
  // Not now, for the same reason as the reveals above.
  if (text !== undefined) setTimeout(() => carried.delete(fileId), 0);
  return text;
};

/** An editor that shows `fileId`, focused or not. */
export const getViewOfFile = (fileId: FileId) =>
  [...mounted.values()].find((editor) => editor.fileId === fileId)?.view ??
  null;

/** Kept in step with the editor store's focused group by the editor pane. */
export const setFocusedEditorGroup = (group: GroupIndex) => {
  focusedGroup = group;
};

/** The focused editor with the file it shows. */
export const getActiveEditor = () => {
  const editor = active();
  return editor ? { fileId: editor.fileId, view: editor.view } : null;
};

/** The focused editor's file, when it is a Markdown one. */
export const getActiveMarkdownFile = () => {
  const editor = active();
  return editor?.commands.isMarkdown(editor.view) ? editor.fileId : null;
};

export const getActiveEditorView = () => active()?.view ?? null;

export const getEditorView = (group: GroupIndex) =>
  mounted.get(group)?.view ?? null;

/** Runs an editor command on the focused editor, if one is mounted. */
export const runEditorCommand = (
  command:
    "toggleComment" | "openSearchPanel" | "openReplacePanel" | "nextProblem",
) => {
  const editor = active();
  if (editor) editor.commands[command](editor.view);
};

/** Symbols of the file shown in `group` (empty until its editor mounts). */
export const getOutline = (group: GroupIndex): OutlineItem[] => {
  const editor = mounted.get(group);
  return editor ? editor.commands.outline(editor.view.state) : [];
};

/** Moves `group`'s editor to a 1-based line and focuses it. */
export const revealLine = (group: GroupIndex, line: number) => {
  const editor = mounted.get(group);
  editor?.commands.reveal(editor.view, { line });
};

/**
 * Focuses `fileId`'s editor and selects `target` in it, now if the focused
 * group shows it or as soon as it mounts there. With `remounts`, the editor
 * there now is about to be replaced (another branch's copy), so it waits.
 */
export const revealInEditor = (
  fileId: FileId,
  target: RevealTarget | null = null,
  { remounts = false }: { remounts?: boolean } = {},
) => {
  const editor = active();
  if (editor?.fileId === fileId && !remounts) {
    editor.commands.reveal(editor.view, target);
    return;
  }
  pendingReveals.set(fileId, target);
};
