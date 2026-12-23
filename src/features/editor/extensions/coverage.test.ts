import { EditorState } from "@codemirror/state";
import { expect, it } from "vitest";

import { coverageField, setCoverage, type CoverageMarker } from "./coverage";

const TEXT = "one\ntwo\nthree\nfour";
const measured = {
  text: TEXT,
  covered: "1",
  partial: "2",
  missed: "3-4",
};

const open = (doc: string) =>
  EditorState.create({ doc, extensions: coverageField }).update({
    effects: setCoverage.of(measured),
  }).state;

/** Each marked line's text with its mark. */
const marksOf = (state: EditorState) => {
  const { marks, stale } = state.field(coverageField)!;
  const lines: string[] = [];
  for (const at = marks.iter(); at.value; at.next()) {
    const marker = at.value as CoverageMarker;
    expect(marker.stale).toBe(stale);
    lines.push(`${state.doc.lineAt(at.from).text}: ${marker.mark}`);
  }
  return { lines, stale };
};

it("marks the measured lines", () => {
  expect(marksOf(open(TEXT))).toEqual({
    lines: ["one: covered", "two: partial", "three: missed", "four: missed"],
    stale: false,
  });
});

it("goes stale on an edit, and drops the marks of changed lines", () => {
  const state = open(TEXT).update({
    changes: { from: 4, to: 7, insert: "2\nextra" },
  }).state;
  expect(marksOf(state)).toEqual({
    lines: ["one: covered", "three: missed", "four: missed"],
    stale: true,
  });
});

it("is current again once the edit is undone", () => {
  const edited = open(TEXT).update({ changes: { from: 0, insert: "x" } }).state;
  expect(marksOf(edited).stale).toBe(true);
  const undone = edited.update({ changes: { from: 0, to: 1 } }).state;
  expect(marksOf(undone)).toEqual(marksOf(open(TEXT)));
});

it("opens a file edited since the run as stale, on the right lines", () => {
  expect(marksOf(open("zero\none\ntwo\nthree"))).toEqual({
    lines: ["one: covered", "two: partial", "three: missed"],
    stale: true,
  });
});

it("keeps the marks of lines around new and removed ones", () => {
  const state = open(TEXT);
  const enter = state.update({ changes: { from: 3, insert: "\n" } }).state;
  expect(marksOf(enter).lines).toHaveLength(4);
  const above = state.update({ changes: { from: 4, insert: "two\n" } }).state;
  expect(marksOf(above).lines).toEqual(marksOf(state).lines);
  const gone = state.update({ changes: { from: 4, to: 8 } }).state;
  expect(marksOf(gone).lines).toEqual([
    "one: covered",
    "three: missed",
    "four: missed",
  ]);
  const joined = state.update({ changes: { from: 3, to: 4 } }).state;
  expect(marksOf(joined).lines).toEqual(["three: missed", "four: missed"]);
});
