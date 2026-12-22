import type { Text } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";

import type { TextEdit } from "./protocol";

/**
 * Makes `edits` in an editor as one undoable step. They were worked out for
 * `doc`, so if the text has changed since, nothing happens.
 */
export const applyToView = (view: EditorView, doc: Text, edits: TextEdit[]) => {
  if (!view.dom.isConnected || !view.state.doc.eq(doc)) return false;
  view.dispatch({
    changes: edits.map(({ from, to, text }) => ({ from, to, insert: text })),
    userEvent: "input.refactor",
  });
  return true;
};
