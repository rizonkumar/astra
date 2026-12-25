import {
  EditorSelection,
  type EditorState,
  type SelectionRange,
} from "@codemirror/state";
import type { EditorView } from "@codemirror/view";

import {
  isLineTransform,
  transformCase,
  transformLines,
  type TextTransform,
} from "../lib/text-transforms";

interface Span {
  from: number;
  to: number;
}

/** The text a range stands for: its lines, its selection or its word. */
const spanOf = (
  { doc, wordAt }: { doc: EditorState["doc"]; wordAt: EditorState["wordAt"] },
  range: SelectionRange,
  transform: TextTransform,
): Span | null => {
  if (!isLineTransform(transform))
    return range.empty ? wordAt(range.head) : range;
  const first = doc.lineAt(range.from);
  let last = doc.lineAt(range.to);
  // A selection that ends at the start of a line leaves that line out.
  if (last.from === range.to && last.number > first.number)
    last = doc.line(last.number - 1);
  // Joining takes the next line along, as there is nothing else to join.
  if (
    transform === "join" &&
    last.number === first.number &&
    first.number < doc.lines
  )
    last = doc.line(first.number + 1);
  return last.number > first.number ? { from: first.from, to: last.to } : null;
};

/** One span where several cursors are on the same text. */
const mergeSpans = (spans: Span[]) => {
  const merged: Span[] = [];
  for (const { from, to } of spans.toSorted((a, b) => a.from - b.from)) {
    const before = merged.at(-1);
    if (before && from < before.to) before.to = Math.max(before.to, to);
    else merged.push({ from, to });
  }
  return merged;
};

/**
 * Sorts, joins or tidies the selected lines, or changes the case of the
 * selected text (the word at the cursor without a selection). One undo step.
 * False when there was nothing to change it on.
 */
export const transformText = (view: EditorView, transform: TextTransform) => {
  const { state } = view;
  if (state.readOnly) return false;
  const { doc, selection } = state;
  const source = { doc, wordAt: (pos: number) => state.wordAt(pos) };
  const spans = mergeSpans(
    selection.ranges.flatMap((range) => spanOf(source, range, transform) ?? []),
  );
  if (spans.length > 0) {
    const edits = spans.map(({ from, to }) => {
      const text = doc.sliceString(from, to);
      const insert = isLineTransform(transform)
        ? transformLines(text.split("\n"), transform).join("\n")
        : transformCase(text, transform);
      return { from, to, insert, changed: insert !== text };
    });
    const changes = state.changes(edits.filter(({ changed }) => changed));
    // A lone cursor in a word stays one; what was selected stays selected.
    const asCursor = !isLineTransform(transform) && selection.main.empty;
    const ranges = edits.map(({ from, insert }) => {
      const start = changes.mapPos(from, -1);
      const end = start + insert.length;
      return asCursor
        ? EditorSelection.cursor(end)
        : EditorSelection.range(start, end);
    });
    const { head } = selection.main;
    const main = spans.findIndex(({ from, to }) => head >= from && head <= to);
    view.dispatch({
      changes,
      selection: EditorSelection.create(ranges, Math.max(main, 0)),
      scrollIntoView: true,
      userEvent: "input",
    });
  }
  view.focus();
  return spans.length > 0;
};
