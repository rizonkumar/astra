import { EditorSelection } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";

import {
  isLineTransform,
  transformCase,
  transformLines,
  type TextTransform,
} from "../lib/text-transforms";

/**
 * Sorts, joins or tidies the selected lines, or changes the case of the
 * selected text (the word at the cursor without a selection). One undo step.
 * False when there was nothing to change it on.
 */
export const transformText = (view: EditorView, transform: TextTransform) => {
  const { state } = view;
  if (state.readOnly) return false;
  const { doc } = state;
  let done = false;

  const spec = state.changeByRange((range) => {
    let { from, to } = range;
    let insert: string;
    if (isLineTransform(transform)) {
      const first = doc.lineAt(from);
      let last = doc.lineAt(to);
      // A selection that ends at the start of a line leaves that line out.
      if (last.from === to && last.number > first.number)
        last = doc.line(last.number - 1);
      // Joining takes the next line along, as there is nothing else to join.
      if (transform === "join" && last.number === first.number) {
        if (first.number === doc.lines) return { range };
        last = doc.line(first.number + 1);
      }
      if (last.number === first.number) return { range };
      ({ from } = first);
      ({ to } = last);
      insert = transformLines(
        doc.sliceString(from, to).split("\n"),
        transform,
      ).join("\n");
    } else {
      const word = range.empty ? state.wordAt(range.head) : range;
      if (!word) return { range };
      ({ from, to } = word);
      insert = transformCase(doc.sliceString(from, to), transform);
    }
    done = true;
    const after =
      range.empty && !isLineTransform(transform)
        ? EditorSelection.cursor(from + insert.length)
        : EditorSelection.range(from, from + insert.length);
    if (insert === doc.sliceString(from, to)) return { range: after };
    return { changes: { from, to, insert }, range: after };
  });

  if (done)
    view.dispatch({ ...spec, scrollIntoView: true, userEvent: "input" });
  view.focus();
  return done;
};
