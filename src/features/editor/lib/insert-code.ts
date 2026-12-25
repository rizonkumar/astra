import type { EditorView } from "@codemirror/view";

/** `code` for a cursor after `before` on its line: indented like that line. */
export const indentForCursor = (code: string, before: string) => {
  const text = code.replace(/\r\n?/g, "\n").replace(/\n+$/, "");
  if (!before || before.trim()) return text;
  return text
    .split("\n")
    .map((line, index) => (index > 0 && line ? before + line : line))
    .join("\n");
};

/** Puts `code` in place of the selection, as one step to undo. */
export const insertCode = (view: EditorView, code: string) => {
  const { state } = view;
  if (state.readOnly) return false;
  const { from, to } = state.selection.main;
  const before = state.sliceDoc(state.doc.lineAt(from).from, from);
  const insert = state.toText(indentForCursor(code, before));
  view.dispatch({
    changes: { from, to, insert },
    selection: { anchor: from + insert.length },
    scrollIntoView: true,
    userEvent: "input.paste",
  });
  view.focus();
  return true;
};
