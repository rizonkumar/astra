import { EditorSelection, EditorState } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { describe, expect, it } from "vitest";

import type { TextTransform } from "../lib/text-transforms";
import { transformText } from "./transform-text";

/** The text after a command, with ranges as [anchor, head] pairs. */
const run = (
  doc: string,
  ranges: [number, number][],
  transform: TextTransform,
) => {
  let state = EditorState.create({
    doc,
    selection: EditorSelection.create(
      ranges.map(([anchor, head]) => EditorSelection.range(anchor, head)),
    ),
    extensions: EditorState.allowMultipleSelections.of(true),
  });
  const view = {
    get state() {
      return state;
    },
    dispatch: (spec: Parameters<EditorState["update"]>[0]) => {
      state = state.update(spec).state;
    },
    focus: () => {},
  };
  const done = transformText(view as unknown as EditorView, transform);
  return { done, text: state.doc.toString() };
};

describe("transformText with several cursors", () => {
  it("joins a line once when two cursors are on it", () => {
    const at: [number, number][] = [
      [0, 0],
      [1, 1],
    ];
    expect(run("ab\ncd\nef", at, "join").text).toBe("ab cd\nef");
  });

  it("joins neighbouring lines that each have a cursor", () => {
    const at: [number, number][] = [
      [0, 0],
      [3, 3],
    ];
    expect(run("ab\ncd\nef", at, "join").text).toBe("ab cd ef");
  });

  it("changes a word once when two cursors are in it", () => {
    const at: [number, number][] = [
      [1, 1],
      [2, 2],
    ];
    expect(run("word", at, "upper").text).toBe("WORD");
  });

  it("changes each of two selections", () => {
    const at: [number, number][] = [
      [0, 2],
      [3, 5],
    ];
    expect(run("ab cd", at, "upper").text).toBe("AB CD");
  });
});
