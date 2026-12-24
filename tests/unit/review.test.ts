import { describe, expect, it } from "vitest";

import {
  countHunks,
  locateHunks,
  runHunks,
  undoInText,
  undoPendingInText,
} from "@/lib/review";

const BEFORE = "a\nb\nc\nd\ne\nf\n";
const FINAL = "a\nB\nc\nd\nE\nE2\nf\n";
const hunks = runHunks(BEFORE, FINAL);
const locate = (current: string, kept: number[] = []) =>
  locateHunks(hunks, FINAL, current, kept);

describe("locateHunks", () => {
  it("places the run's hunks in the file as the run left it", () => {
    expect(locate(FINAL).map((h) => [h.id, h.state, h.at])).toEqual([
      [0, "pending", 1],
      [1, "pending", 4],
    ]);
  });

  it("follows edits the user made elsewhere without counting them", () => {
    const placed = locate(`top\n${FINAL}x\n`);
    expect(placed.map((h) => [h.state, h.at])).toEqual([
      ["pending", 2],
      ["pending", 5],
    ]);
    expect(countHunks(placed)).toEqual({ pending: 2, kept: 0, undone: 0 });
  });

  it("reads undone hunks from the text, so ⌘Z brings them back", () => {
    const undone = undoInText(FINAL, locate(FINAL)[1])!;
    expect(countHunks(locate(undone))).toEqual({
      pending: 1,
      kept: 0,
      undone: 1,
    });
    // Back to the agent's lines: pending again.
    expect(countHunks(locate(FINAL)).undone).toBe(0);
  });

  it("marks a hunk whose lines the user changed as edited, and refuses to undo it", () => {
    const placed = locate("a\nBx\nc\nd\nE\nE2\nf\n");
    expect(placed[0].state).toBe("edited");
    expect(undoInText("a\nBx\nc\nd\nE\nE2\nf\n", placed[0])).toBeNull();
  });

  it("keeps kept hunks out of the pending count", () => {
    expect(countHunks(locate(FINAL, [0]))).toEqual({
      pending: 1,
      kept: 1,
      undone: 0,
    });
  });
});

describe("undoInText / undoPendingInText", () => {
  it("keeps CRLF line breaks", () => {
    const crlf = FINAL.replace(/\n/g, "\r\n");
    expect(undoInText(crlf, locate(crlf)[0])).toBe(
      "a\r\nb\r\nc\r\nd\r\nE\r\nE2\r\nf\r\n",
    );
  });

  it("undoes every pending hunk and leaves the user's edits", () => {
    const current = `top\n${FINAL}`;
    const { text, undone } = undoPendingInText(current, locate(current));
    expect(undone).toBe(2);
    expect(text).toBe(`top\n${BEFORE}`);
  });

  it("counts a hunk as undone though the line beside it changed as well", () => {
    // The user edited "a", right above the agent's "B".
    const current = FINAL.replace("a\n", "A2\n");
    const { text } = undoPendingInText(current, locate(current));
    expect(text).toBe(BEFORE.replace("a\n", "A2\n"));
    expect(countHunks(locate(text))).toEqual({
      pending: 0,
      kept: 0,
      undone: 2,
    });
  });

  it("undoes pure deletions and created files", () => {
    const deletion = runHunks("x\ny\nz", "x\nz");
    const placed = locateHunks(deletion, "x\nz", "x\nz", []);
    expect(undoInText("x\nz", placed[0])).toBe("x\ny\nz");

    const created = runHunks("", "hi\nthere");
    const all = locateHunks(created, "hi\nthere", "hi\nthere", []);
    expect(undoInText("hi\nthere", all[0])).toBe("");
  });
});
