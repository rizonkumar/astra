import type { EditorView } from "@codemirror/view";

/**
 * `code` for a cursor between `before` and `after` on its line. At the start
 * of a line it is indented like that line, whose text then goes under it.
 */
export const fitToCursor = (code: string, before: string, after = "") => {
  const text = code.replace(/\r\n?/g, "\n").replace(/\n+$/, "");
  if (before.trim()) return text;
  const lines = text.split("\n");
  if (after.trim()) lines.push("");
  return lines
    .map((line, index) =>
      index > 0 && (line || index === lines.length - 1) ? before + line : line,
    )
    .join("\n");
};

/** Puts `code` in place of the selection, as one step to undo. */
export const insertCode = (view: EditorView, code: string) => {
  const { state } = view;
  if (state.readOnly) return false;
  const { from, to } = state.selection.main;
  const before = state.sliceDoc(state.doc.lineAt(from).from, from);
  // A selection is replaced: what follows it stays where it is.
  const after = from === to ? state.sliceDoc(to, state.doc.lineAt(to).to) : "";
  const insert = state.toText(fitToCursor(code, before, after));
  view.dispatch({
    changes: { from, to, insert },
    selection: { anchor: from + insert.length },
    scrollIntoView: true,
    userEvent: "input.paste",
  });
  view.focus();
  return true;
};
