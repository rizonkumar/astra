import { EditorState } from "@codemirror/state";
import { describe, expect, it } from "vitest";

import {
  review,
  reviewHunkCount,
  setReview,
  setReviewClosed,
} from "@/features/editor/extensions/review";

const BEFORE = "a\nb\nc\nd\n";
const FINAL = "a\nB\nc\nD\n";

/** An editor showing FINAL with its review, after the user undid both hunks. */
const undoneEditor = () => {
  const state = EditorState.create({
    doc: BEFORE,
    extensions: review({ current: null }),
  });
  return state.update({
    effects: setReview.of({ before: BEFORE, final: FINAL, keptIds: [] }),
  }).state;
};

const replaceLine = (state: EditorState, line: number, text: string) => {
  const { from, to } = state.doc.line(line);
  return state.update({ changes: { from, to, insert: text } }).state;
};

describe("a review closed on the server", () => {
  it("shows a hunk again when its change comes back word for word", () => {
    let state = undoneEditor().update({
      effects: setReviewClosed.of(true),
    }).state;
    expect(reviewHunkCount(state)).toBe(0);
    state = replaceLine(state, 2, "B");
    expect(reviewHunkCount(state)).toBe(1);
  });

  it("doesn't show the user's own typing over an undone hunk", () => {
    let state = undoneEditor().update({
      effects: setReviewClosed.of(true),
    }).state;
    state = replaceLine(state, 2, "b!");
    expect(reviewHunkCount(state)).toBe(0);
  });

  it("shows edited hunks again once it is open", () => {
    let state = undoneEditor().update({
      effects: setReviewClosed.of(true),
    }).state;
    state = replaceLine(state, 2, "b!");
    state = state.update({ effects: setReviewClosed.of(false) }).state;
    expect(reviewHunkCount(state)).toBe(1);
  });
});
