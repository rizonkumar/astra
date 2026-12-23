import { describe, expect, it } from "vitest";

import { diffLines, toRows } from "@/lib/diff";

import { changeStarts, stepIndex } from "./diff-nav";

describe("changeStarts", () => {
  it("finds the first row of each block of changed lines", () => {
    const before = ["a", "b", "c", "d", "e"];
    const after = ["A", "b", "c", "d", "E"];
    const rows = toRows(diffLines(before, after));
    const starts = changeStarts(rows);
    expect(starts).toHaveLength(2);
    for (const start of starts) {
      expect(rows[start]).toMatchObject({
        kind: "line",
        line: { type: "del" },
      });
    }
  });

  it("is empty for an unchanged file", () => {
    expect(changeStarts(toRows(diffLines(["a"], ["a"])))).toEqual([]);
  });
});

describe("stepIndex", () => {
  it("starts at either end and wraps", () => {
    expect(stepIndex(-1, 3, 1)).toBe(0);
    expect(stepIndex(-1, 3, -1)).toBe(2);
    expect(stepIndex(2, 3, 1)).toBe(0);
    expect(stepIndex(0, 3, -1)).toBe(2);
    expect(stepIndex(-1, 0, 1)).toBeNull();
  });
});
