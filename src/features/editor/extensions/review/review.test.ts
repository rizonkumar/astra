import { EditorState } from "@codemirror/state";
import { describe, expect, it } from "vitest";

import {
  refreshReview,
  review,
  reviewHunkCount,
  reviewLineMarks,
  setReview,
} from "./index";

const lines = (count: number) =>
  Array.from({ length: count }, (_, i) => `line ${i}`);

/** A file where the run changed the line at `at`. */
const setup = (count: number, at: number) => {
  const before = lines(count);
  const final = [...before];
  final[at] = "changed by the agent";
  const state = EditorState.create({
    doc: final.join("\n"),
    extensions: review({ current: null }),
  });
  return state.update({
    effects: setReview.of({
      before: before.join("\n"),
      final: final.join("\n"),
      keptIds: [],
    }),
  }).state;
};

describe("review hunks", () => {
  it("re-locates on every edit in a small file", () => {
    const state = setup(20, 10);
    expect(reviewLineMarks(state).map((mark) => mark.line)).toEqual([11]);
    const next = state.update({
      changes: { from: 0, insert: "new first line\n" },
    }).state;
    expect(reviewLineMarks(next).map((mark) => mark.line)).toEqual([12]);
  });

  it("waits for a refresh in a large file, then moves the hunk", () => {
    const state = setup(8_000, 4_000);
    expect(reviewHunkCount(state)).toBe(1);
    expect(reviewLineMarks(state)[0].line).toBe(4_001);

    const edited = state.update({
      changes: { from: 0, insert: "new first line\n" },
    }).state;
    // Lazy: the hunk list is not rebuilt per keystroke.
    expect(reviewLineMarks(edited)[0].line).toBe(4_001);

    const refreshed = edited.update({ effects: refreshReview.of(null) }).state;
    expect(reviewLineMarks(refreshed)[0].line).toBe(4_002);
  });

  it("a refresh with nothing stale changes nothing", () => {
    const state = setup(8_000, 4_000);
    const again = state.update({ effects: refreshReview.of(null) }).state;
    expect(reviewLineMarks(again)).toEqual(reviewLineMarks(state));
  });
});
