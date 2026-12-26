import type { EditorView } from "@codemirror/view";

import type { Id } from "../../../../convex/_generated/dataModel";
import type { PeekContent } from "../extensions/peek/content";
import type { ReviewSource } from "../extensions/review";
import type { GroupIndex } from "../store/use-editor-store";
import type { EditorCommands, OutlineItem } from "./editor-commands";
import type { TextTransform } from "./text-transforms";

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

/** Told of each place asked for, also when no editor shows its file yet. */
const revealListeners = new Set<
  (fileId: FileId, target: RevealTarget) => void
>();

export const onReveal = (
  listener: (fileId: FileId, target: RevealTarget) => void,
) => {
  revealListeners.add(listener);
  return () => {
    revealListeners.delete(listener);
  };
};

/** The place an editor of `fileId` goes to once it mounts, if any. */
export const getPendingReveal = (fileId: FileId) =>
  pendingReveals.get(fileId) ?? null;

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
  tellActiveListeners("editor");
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
    if (mounted.get(group) !== entry) return;
    mounted.delete(group);
    tellActiveListeners("editor");
  };
};

/** Other mounted views of `fileId` (the same file open in both groups). */
export const getPeerViews = (fileId: FileId, view: EditorView) =>
  [...mounted.values()].flatMap((editor) =>
    editor.fileId === fileId && editor.view !== view ? [editor.view] : [],
  );

/** What changed about the focused editor: which one it is, its text or its cursor. */
type ActiveEditorChange = "editor" | "text" | "cursor";

const activeListeners = new Set<(change: ActiveEditorChange) => void>();

export const onActiveEditorChange = (
  listener: (change: ActiveEditorChange) => void,
) => {
  activeListeners.add(listener);
  return () => {
    activeListeners.delete(listener);
  };
};

const tellActiveListeners = (change: ActiveEditorChange) =>
  activeListeners.forEach((listener) => listener(change));

/** Called by each mounted editor as its text or cursor changes. */
export const reportEditorUpdate = (
  view: EditorView,
  change: "text" | "cursor",
) => {
  if (mounted.get(focusedGroup)?.view === view) tellActiveListeners(change);
};

export interface ActiveOutline {
  fileId: FileId;
  items: OutlineItem[];
  /** The cursor's line, from 1. */
  line: number;
}

const lineOf = ({ state }: EditorView) =>
  state.doc.lineAt(state.selection.main.head).number;

export const getActiveLine = () => {
  const editor = mounted.get(focusedGroup);
  return editor ? lineOf(editor.view) : null;
};

/**
 * The focused group's symbols; null while it shows no code, also when the
 * other side of a split does.
 */
export const getActiveOutline = (): ActiveOutline | null => {
  const editor = mounted.get(focusedGroup);
  if (!editor) return null;
  const { fileId, view, commands } = editor;
  return { fileId, items: commands.outline(view.state), line: lineOf(view) };
};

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

/**
 * Goes to `target` in the focused editor. That can be a file only a branch
 * has, which is not the active tab's.
 */
export const revealInActiveEditor = (target: RevealTarget) => {
  const editor = active();
  if (editor) revealInEditor(editor.fileId, target);
};

/** An editor that shows `fileId`, focused or not. */
export const getViewOfFile = (fileId: FileId) =>
  [...mounted.values()].find((editor) => editor.fileId === fileId)?.view ??
  null;

/** Kept in step with the editor store's focused group by the editor pane. */
export const setFocusedEditorGroup = (group: GroupIndex) => {
  if (focusedGroup === group) return;
  focusedGroup = group;
  tellActiveListeners("editor");
};

/** The focused editor with the file it shows. */
export const getActiveEditor = () => {
  const editor = active();
  return editor ? { fileId: editor.fileId, view: editor.view } : null;
};

export const getActiveEditorView = () => active()?.view ?? null;

export const getEditorView = (group: GroupIndex) =>
  mounted.get(group)?.view ?? null;

/** Runs an editor command on the focused editor, if one is mounted. */
export const runEditorCommand = (
  command:
    | "toggleComment"
    | "openSearchPanel"
    | "openReplacePanel"
    | "nextProblem"
    | "toggleBookmark"
    | "showParameterHint"
    | "foldAll"
    | "unfoldAll"
    | "addCursorAbove"
    | "addCursorBelow"
    | "duplicateLine"
    | "expandSelection"
    | "shrinkSelection",
) => {
  const editor = active();
  if (editor) editor.commands[command](editor.view);
};

/** Puts a cursor at every occurrence; says why not when it didn't. */
export const selectAllInEditor = () => {
  const editor = active();
  return editor ? editor.commands.selectAllOccurrences(editor.view) : null;
};

/** Opens the picker for the colour at the cursor; false when it has none. */
export const editColorInEditor = () => {
  const editor = active();
  return editor ? editor.commands.editColor(editor.view) : false;
};

/** Changes the selected lines or text of the focused editor. */
export const transformInEditor = (transform: TextTransform) => {
  const editor = active();
  return editor ? editor.commands.transformText(editor.view, transform) : false;
};

/** Shows code from elsewhere under a line of `view`, if it is still open. */
export const showPeek = (view: EditorView, content: PeekContent) =>
  [...mounted.values()]
    .find((editor) => editor.view === view)
    ?.commands.peek(view, content);

/**
 * Moves `group`'s editor (the focused one by default) to the next (1) or
 * previous (-1) change to review; with `fromTop`, counted from the first line.
 */
export const goToReviewHunk = (
  direction: 1 | -1,
  { group, fromTop = false }: { group?: GroupIndex; fromTop?: boolean } = {},
) => {
  const editor = group === undefined ? active() : mounted.get(group);
  if (!editor) return;
  if (fromTop) editor.view.dispatch({ selection: { anchor: 0 } });
  editor.commands.gotoHunk(editor.view, direction);
};

/** Undoes every change to review in `group`'s file; null without an editor. */
export const undoAllReviewHunks = (group: GroupIndex) => {
  const editor = mounted.get(group);
  return editor ? editor.commands.undoAllHunks(editor.view) : null;
};

/** Puts `source`'s hunks in `group`'s editor. */
export const showReviewSource = (
  group: GroupIndex,
  source: ReviewSource | null,
) => {
  const editor = mounted.get(group);
  editor?.commands.setReview(editor.view, source);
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
  } else {
    pendingReveals.set(fileId, target);
  }
  if (target) revealListeners.forEach((listener) => listener(fileId, target));
};
