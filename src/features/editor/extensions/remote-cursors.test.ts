import { EditorState, Transaction } from "@codemirror/state";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { throttleLatest } from "../hooks/use-live-cursors";
import {
  remoteCursors,
  setRemoteCursors,
  toOffset,
  toPosition,
} from "./remote-cursors";
import { EditorView } from "@codemirror/view";

const start = (doc: string, line: number, column: number) =>
  EditorState.create({ doc, extensions: remoteCursors }).update({
    effects: setRemoteCursors.of([
      {
        userId: "ann",
        name: "Ann",
        anchor: { line, column },
        head: { line, column },
      },
    ]),
  }).state;

/** Where the caret is drawn. */
const caretAt = (state: EditorState) => {
  const found: number[] = [];
  for (const source of state.facet(EditorView.decorations)) {
    if (typeof source === "function") continue;
    source.between(0, state.doc.length, (from, to, value) => {
      if (value.spec.widget) found.push(from);
    });
  }
  return found;
};

describe("remote cursors", () => {
  it("keeps places the text doesn't have yet inside it", () => {
    const { doc } = EditorState.create({ doc: "ab\ncd" });
    expect(toOffset(doc, { line: 9, column: 9 })).toBe(5);
    expect(toOffset(doc, { line: 1, column: 9 })).toBe(2);
    expect(toPosition(doc, 4)).toEqual({ line: 2, column: 1 });
  });

  it("moves along with this editor's own edits", () => {
    const state = start("ab\ncd", 2, 1);
    expect(caretAt(state)).toEqual([4]);
    const next = state.update({ changes: { from: 0, insert: "xx\n" } }).state;
    expect(caretAt(next)).toEqual([7]);
  });

  it("goes to the named place once the other's text arrives", () => {
    const state = start("ab", 1, 5);
    expect(caretAt(state)).toEqual([2]);
    const next = state.update({
      changes: { from: 2, insert: "cdef" },
      annotations: Transaction.remote.of(true),
    }).state;
    expect(caretAt(next)).toEqual([5]);
  });
});

describe("throttleLatest", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("sends the first at once and then only the latest", () => {
    const sent: number[] = [];
    const { push, stop } = throttleLatest((n: number) => sent.push(n), 100);
    for (const n of [1, 2, 3]) push(n);
    expect(sent).toEqual([1]);
    vi.advanceTimersByTime(100);
    expect(sent).toEqual([1, 3]);
    vi.advanceTimersByTime(500);
    push(4);
    push(5);
    stop();
    vi.advanceTimersByTime(500);
    expect(sent).toEqual([1, 3, 4]);
  });
});
