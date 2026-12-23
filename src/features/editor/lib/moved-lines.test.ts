import { describe, expect, it } from "vitest";

import { findMovedLines } from "./moved-lines";

const PIECE = ["export function total() {", "  return 1;", "}"];

describe("findMovedLines", () => {
  it("stays when nothing changed", () => {
    expect(findMovedLines(["", ...PIECE], PIECE, 2)).toBe(2);
  });

  it("follows lines that moved down or up", () => {
    expect(findMovedLines(["a", "b", "c", ...PIECE], PIECE, 1)).toBe(4);
    expect(findMovedLines(PIECE, PIECE, 9)).toBe(1);
  });

  it("takes the nearest of several", () => {
    const now = [...PIECE, "", ...PIECE, "", ...PIECE];
    expect(findMovedLines(now, PIECE, 6)).toBe(5);
  });

  it("looks for the first line when the rest was edited", () => {
    const now = ["// new", PIECE[0], "  return 2;", "}"];
    expect(findMovedLines(now, PIECE, 1)).toBe(2);
    expect(findMovedLines(now, ["}", ...PIECE], 1)).toBe(1);
  });

  it("knows a long line that was cut", () => {
    expect(
      findMovedLines(["x", "const long = 12345;"], ["const long…"], 1),
    ).toBe(2);
  });

  it("stays when the code is gone", () => {
    expect(findMovedLines(["other"], PIECE, 7)).toBe(7);
    expect(findMovedLines(["other"], [], 7)).toBe(7);
  });
});
