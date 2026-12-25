import { EditorState } from "@codemirror/state";
import { describe, expect, it } from "vitest";

import { lineFeeds, readCompared, replaceCompared } from "./compare-clipboard";

const DOC = "one\ntwo\none\nthree";
const open = (anchor = 0, head = anchor, doc = DOC) =>
  EditorState.create({ doc, selection: { anchor, head } });
const edit = (state: EditorState, from: number, to: number, insert: string) =>
  state.update({ changes: { from, to, insert } }).state;
const replaced = (
  state: EditorState,
  compared: ReturnType<typeof readCompared>,
) => {
  const spec = replaceCompared(state, compared, "new");
  return spec && state.update(spec).state.doc.toString();
};

describe("readCompared", () => {
  it("takes the file without a selection", () => {
    expect(readCompared(open(5))).toMatchObject({ whole: true, text: DOC });
  });

  it("takes the selection, also one made backwards", () => {
    expect(readCompared(open(7, 4))).toMatchObject({
      whole: false,
      from: 4,
      to: 7,
      text: "two",
    });
  });
});

describe("replaceCompared", () => {
  it("replaces the file or the selection", () => {
    expect(replaced(open(), readCompared(open()))).toBe("new");
    expect(replaced(open(4, 7), readCompared(open(4, 7)))).toBe(
      "one\nnew\none\nthree",
    );
  });

  it("follows a selection that an edit above moved", () => {
    const start = open(8, 11);
    const now = edit(start, 0, 0, "zero\n");
    expect(replaced(now, readCompared(start))).toBe(
      "zero\none\ntwo\nnew\nthree",
    );
  });

  it("never takes the same text in another place", () => {
    // The second "one" was selected and deleted; the first is still there.
    const start = open(8, 11);
    expect(replaced(edit(start, 8, 12, ""), readCompared(start))).toBeNull();
  });

  it("leaves out text typed right beside the selection", () => {
    const start = open(4, 7);
    expect(replaced(edit(start, 7, 7, "!"), readCompared(start))).toBe(
      "one\nnew!\none\nthree",
    );
    expect(replaced(edit(start, 4, 4, "?"), readCompared(start))).toBe(
      "one\n?new\none\nthree",
    );
  });

  it("refuses when the compared text was changed", () => {
    const start = open(4, 7);
    expect(replaced(edit(start, 5, 6, "W"), readCompared(start))).toBeNull();
    expect(replaced(edit(open(), 0, 1, "O"), readCompared(open()))).toBeNull();
  });

  it("refuses once the file can't be edited", () => {
    const locked = EditorState.create({
      doc: DOC,
      extensions: EditorState.readOnly.of(true),
    });
    expect(replaced(locked, readCompared(open()))).toBeNull();
  });
});

describe("lineFeeds", () => {
  it("turns Windows and old Mac line breaks into \\n", () => {
    expect(lineFeeds("a\r\nb\rc\nd")).toBe("a\nb\nc\nd");
  });
});
