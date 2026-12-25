import { history, undo } from "@codemirror/commands";
import { EditorState, Transaction } from "@codemirror/state";
import { expect, it } from "vitest";

import { tidyChanges, type TidyRules } from "./tidy";

const BOTH: TidyRules = {
  trimTrailingWhitespace: true,
  insertFinalNewline: true,
};

const tidied = (
  doc: string,
  rules: Partial<TidyRules> = {},
  cursors?: number[],
) => {
  const state = EditorState.create({ doc });
  const changes = tidyChanges(state, { ...BOTH, ...rules }, cursors);
  return changes && state.update({ changes }).state.doc.toString();
};

it("takes the spaces at the ends of lines and ends the file", () => {
  expect(tidied("a  \n\t\n b\t \nc ")).toBe("a\n\n b\nc\n");
});

it("has nothing to do in a tidy file, or an empty one", () => {
  expect(tidied("a\nb\n")).toBeNull();
  expect(tidied("")).toBeNull();
});

it("does only what is asked", () => {
  expect(tidied("a  ", { insertFinalNewline: false })).toBe("a");
  expect(tidied("a  ", { trimTrailingWhitespace: false })).toBe("a  \n");
});

it("doesn't add a line after one that becomes empty", () => {
  expect(tidied("a\n   ")).toBe("a\n");
  expect(tidied("a\n   ", { trimTrailingWhitespace: false })).toBe("a\n   \n");
});

it("leaves the lines with a cursor alone", () => {
  expect(tidied("a  \nb  \nc  \n", {}, [2, 9])).toBe("a  \nb\nc  \n");
  expect(tidied("a\n    ", {}, [6])).toBe("a\n    \n");
});

it("keeps Markdown's line breaks", () => {
  const keep = { keepLineBreaks: true };
  expect(tidied("a  \nb \nc   \n  \n", keep)).toBe("a  \nb\nc\n\n");
});

it("keeps the cursor where it is when the file's end moves", () => {
  const state = EditorState.create({ doc: "a", selection: { anchor: 1 } });
  const next = state.update({ changes: tidyChanges(state, BOTH, [1])! }).state;
  expect(next.selection.main.head).toBe(1);
});

it("isn't a step of its own to undo", () => {
  let state = EditorState.create({ doc: "a", extensions: history() });
  state = state.update({
    changes: { from: 1, insert: "b  \nc" },
    userEvent: "input",
  }).state;
  state = state.update({
    changes: tidyChanges(state, BOTH)!,
    annotations: Transaction.addToHistory.of(false),
  }).state;
  expect(state.doc.toString()).toBe("ab\nc\n");
  undo({ state, dispatch: (tr) => (state = tr.state) });
  expect(state.doc.toString()).toBe("a\n");
});
