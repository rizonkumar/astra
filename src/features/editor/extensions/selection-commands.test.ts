import { javascript } from "@codemirror/lang-javascript";
import { EditorSelection, EditorState } from "@codemirror/state";
import { describe, expect, it } from "vitest";

import {
  expandedSelections,
  expandSelection,
  selectAllOccurrences,
  shrinkSelection,
} from "./selection-commands";

/** `|` marks the cursor. */
const open = (marked: string, extensions = [javascript()]) => {
  const anchor = marked.indexOf("|");
  return EditorState.create({
    doc: marked.replace("|", ""),
    selection: { anchor },
    extensions: [
      expandedSelections,
      EditorState.allowMultipleSelections.of(true),
      ...extensions,
    ],
  });
};

const after = <Result>(
  state: EditorState,
  command: (target: {
    state: EditorState;
    dispatch: (tr: { state: EditorState }) => void;
  }) => Result,
) => {
  let next = state;
  const result = command({ state, dispatch: (tr) => (next = tr.state) });
  return { state: next, result };
};

const selected = ({ selection, doc }: EditorState) =>
  selection.ranges.map(({ from, to }) => doc.sliceString(from, to));

describe("select all occurrences", () => {
  it("takes whole words at a cursor, and any text that is selected", () => {
    const state = open("const i|d = 1;\nwidth(id);\nid;");
    const words = after(state, selectAllOccurrences);
    expect(words.result).toBeNull();
    expect(words.state.selection.ranges.map(({ from }) => from)).toEqual([
      6, 20, 25,
    ]);
    const text = state.update({
      selection: EditorSelection.single(6, 8),
    }).state;
    expect(selected(after(text, selectAllOccurrences).state)).toHaveLength(4);
  });

  it("keeps the main cursor where it was, and says when it can't", () => {
    const { state } = after(open("a b a| b a"), selectAllOccurrences);
    expect(state.selection.mainIndex).toBe(1);
    expect(after(open("a  |  b"), selectAllOccurrences).result).toBe("nothing");
    expect(
      after(open(`|${"a ".repeat(6_000)}`), selectAllOccurrences).result,
    ).toBe("tooMany");
  });
});

describe("expand and shrink", () => {
  it("follows the syntax and finds the way back", () => {
    let state = open("call(one, t|wo);");
    const steps = [];
    for (let step = 0; step < 3; step++) {
      ({ state } = after(state, expandSelection));
      steps.push(...selected(state));
    }
    expect(steps).toEqual(["two", "(one, two)", "call(one, two)"]);
    for (const back of ["(one, two)", "two", ""]) {
      ({ state } = after(state, shrinkSelection));
      expect(selected(state)).toEqual([back]);
    }
    expect(state.selection.main.head).toBe(11);
    expect(after(state, shrinkSelection).result).toBe(false);
  });

  it("forgets the way back once the cursor moves", () => {
    const { state } = after(open("call(t|wo);"), expandSelection);
    const moved = state.update({ selection: { anchor: 0 } }).state;
    expect(after(moved, shrinkSelection).result).toBe(false);
  });

  it("goes by words and lines where there is no syntax", () => {
    let state = open("one\n  two th|ree\nfour", []);
    const steps = [];
    for (let step = 0; step < 3; step++) {
      ({ state } = after(state, expandSelection));
      steps.push(...selected(state));
    }
    expect(steps).toEqual(["three", "two three", "one\n  two three\nfour"]);
    expect(after(state, expandSelection).result).toBe(false);
  });
});
