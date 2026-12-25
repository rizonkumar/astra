import {
  addCursorAbove,
  addCursorBelow,
  copyLineDown,
  toggleComment,
} from "@codemirror/commands";
import { unfoldAll } from "@codemirror/language";
import { nextDiagnostic } from "@codemirror/lint";
import { openSearchPanel } from "@codemirror/search";
import { EditorSelection } from "@codemirror/state";
import { EditorView } from "@codemirror/view";

import { toggleBookmark } from "@/features/bookmarks/extensions/bookmarks";

import { showParameterHint } from "@/features/intellisense/extensions/parameter-hints";

import { editColor } from "@/features/styles/extensions/colors";

import { openReplacePanel } from "../extensions/find-panel";
import { getOutline } from "../extensions/outline";
import { openPeek } from "../extensions/peek";
import {
  gotoHunk,
  setReview,
  undoAllHunks,
  type ReviewSource,
} from "../extensions/review";
import {
  expandSelection,
  foldAll,
  selectAllOccurrences,
  shrinkSelection,
} from "../extensions/selection-commands";
import { transformText } from "../extensions/transform-text";
import type { RevealTarget } from "./editor-bridge";
import { findMovedLines } from "./moved-lines";

export type { OutlineItem } from "../extensions/outline";

/** Runs `command`, then leaves the keyboard in the editor (not the palette). */
const thenFocus =
  <Result>(command: (view: EditorView) => Result) =>
  (view: EditorView) => {
    const result = command(view);
    view.focus();
    return result;
  };

/**
 * Commands that need CodeMirror's runtime. They ship with the editor chunk and
 * reach the workbench through the bridge, so the IDE shell stays light.
 */
export const editorCommands = {
  /** Selects `target` (or just focuses when null) and scrolls it into view. */
  reveal: (view: EditorView, target: RevealTarget | null) => {
    if (!target) {
      view.focus();
      return;
    }
    const { column = 0, length = 0, lines } = target;
    const { doc } = view.state;
    const line = lines
      ? findMovedLines(doc.toString().split("\n"), lines, target.line)
      : target.line;
    const lineInfo = doc.line(Math.min(Math.max(1, line), doc.lines));
    const from = Math.min(lineInfo.from + column, lineInfo.to);
    const to = Math.min(from + length, lineInfo.to);
    view.dispatch({
      selection: EditorSelection.single(from, to),
      // The whole match: far along a long line, its start alone is not enough.
      effects: EditorView.scrollIntoView(EditorSelection.range(from, to), {
        y: "center",
      }),
    });
    view.focus();
  },
  toggleComment: (view: EditorView) => {
    toggleComment(view);
  },
  openSearchPanel: (view: EditorView) => {
    openSearchPanel(view);
  },
  openReplacePanel: (view: EditorView) => {
    openReplacePanel(view);
  },
  /** Selects the next error or warning, starting over after the last. */
  nextProblem: (view: EditorView) => {
    nextDiagnostic(view);
    view.focus();
  },
  toggleBookmark,
  showParameterHint: thenFocus(showParameterHint),
  foldAll: thenFocus(foldAll),
  unfoldAll: thenFocus(unfoldAll),
  addCursorAbove: thenFocus(addCursorAbove),
  addCursorBelow: thenFocus(addCursorBelow),
  duplicateLine: thenFocus(copyLineDown),
  expandSelection: thenFocus(expandSelection),
  shrinkSelection: thenFocus(shrinkSelection),
  selectAllOccurrences: thenFocus(selectAllOccurrences),
  editColor,
  transformText,
  peek: openPeek,
  gotoHunk,
  undoAllHunks,
  /** Places the hunks of a run (null: none) anew. */
  setReview: (view: EditorView, source: ReviewSource | null) => {
    view.dispatch({ effects: setReview.of(source) });
  },
  outline: getOutline,
};

export type EditorCommands = typeof editorCommands;
