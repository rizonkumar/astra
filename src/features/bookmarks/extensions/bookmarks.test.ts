import {
  history,
  moveLineDown,
  moveLineUp,
  redo,
  undo,
} from "@codemirror/commands";
import {
  EditorState,
  type StateCommand,
  type TransactionSpec,
} from "@codemirror/state";
import { describe, expect, it } from "vitest";

import { bookmarks, readMarks, setMarks } from "./bookmarks";

const start = (lines: number[], doc = "one\ntwo\nthree\nfour") => {
  const state = EditorState.create({
    doc,
    extensions: [history(), bookmarks(() => undefined)],
  });
  return state.update({ effects: setMarks(state.doc, lines) }).state;
};
const run = (state: EditorState, command: StateCommand | object) => {
  let next = state;
  (command as StateCommand)({ state, dispatch: (tr) => (next = tr.state) });
  return next;
};
const edit = (state: EditorState, spec: TransactionSpec) =>
  state.update(spec).state;
const marked = (state: EditorState) =>
  readMarks(state).map(({ line, lines }) => `${line} ${lines[0]}`);

describe("bookmark positions", () => {
  it("follows its line when others come and go above it", () => {
    let state = start([3]);
    state = edit(state, { changes: { from: 0, insert: "zero\n" } });
    expect(marked(state)).toEqual(["4 three"]);
    state = edit(state, { changes: { from: 0, to: 9 } });
    expect(marked(state)).toEqual(["2 three"]);
  });

  it("goes down with the text when a line is put in right at its start", () => {
    const state = edit(start([2]), { changes: { from: 4, insert: "new\n" } });
    expect(marked(state)).toEqual(["3 two"]);
  });

  it("stays while its line is edited, emptied or split", () => {
    expect(
      marked(edit(start([2]), { changes: { from: 4, insert: "a " } })),
    ).toEqual(["2 a two"]);
    expect(marked(edit(start([2]), { changes: { from: 4, to: 7 } }))).toEqual([
      "2 ",
    ]);
    expect(
      marked(edit(start([2]), { changes: { from: 5, insert: "\n" } })),
    ).toEqual(["2 t"]);
  });

  it("is one mark when two marked lines are joined", () => {
    const state = edit(start([1, 2]), { changes: { from: 3, to: 4 } });
    expect(marked(state)).toEqual(["1 onetwo"]);
  });

  it("goes with a deleted line and comes back with undo", () => {
    let state = edit(start([2, 4]), { changes: { from: 4, to: 8 } });
    expect(marked(state)).toEqual(["3 four"]);
    state = run(state, undo);
    expect(marked(state)).toEqual(["2 two", "4 four"]);
    expect(marked(run(state, redo))).toEqual(["3 four"]);
  });

  it("goes with a deleted last line", () => {
    const state = edit(start([4]), { changes: { from: 13, to: 18 } });
    expect(marked(state)).toEqual([]);
  });

  it("moves along with a line, and with the one it trades places with", () => {
    const at = (state: EditorState, line: number) =>
      edit(state, { selection: { anchor: state.doc.line(line).from } });
    expect(marked(run(at(start([2]), 2), moveLineDown))).toEqual(["3 two"]);
    expect(marked(run(at(start([2]), 2), moveLineUp))).toEqual(["1 two"]);
    expect(marked(run(at(start([3]), 2), moveLineDown))).toEqual(["2 three"]);
    expect(marked(run(at(start([2]), 3), moveLineUp))).toEqual(["3 two"]);
  });

  it("stays in place when its lines are rewritten together", () => {
    const state = edit(start([2]), {
      changes: { from: 0, to: 13, insert: "ONE\nTWO\nTHREE" },
    });
    expect(marked(state)).toEqual(["2 TWO"]);
  });

  it("finds its line in a new version of the whole file", () => {
    const state = edit(start([2]), {
      changes: { from: 0, to: 18, insert: "zero\none\ntwo" },
    });
    expect(marked(state)).toEqual(["3 two"]);
  });

  it("puts a mark for a line past the end on the last one", () => {
    expect(marked(start([99]))).toEqual(["4 four"]);
  });
});
