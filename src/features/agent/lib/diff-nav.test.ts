import { afterEach, describe, expect, it, vi } from "vitest";

import { diffLines, toRows } from "@/lib/diff";

import {
  centerInScroller,
  changeStarts,
  revealInScroller,
  stepIndex,
} from "./diff-nav";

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

describe("scrolling inside the diff", () => {
  afterEach(() => vi.unstubAllGlobals());

  /** A 40px row at `top` in a 200px list, inside a sheet that only clips. */
  const layout = (top: number) => {
    vi.stubGlobal("getComputedStyle", (box: { overflowY: string }) => box);
    const box = (overflowY: string, parentElement: unknown) => ({
      overflowY,
      parentElement,
      scrollHeight: 1000,
      clientHeight: 200,
      scrollBy: vi.fn(),
      getBoundingClientRect: () => ({ top: 100, bottom: 300, height: 200 }),
    });
    const sheet = box("hidden", null);
    const list = box("auto", sheet);
    const row = {
      parentElement: box("visible", list),
      getBoundingClientRect: () => ({ top, bottom: top + 40, height: 40 }),
    } as unknown as Element;
    return { sheet, list, row };
  };

  it("centers a row in its own list and leaves the sheet alone", () => {
    const { sheet, list, row } = layout(500);
    centerInScroller(row);
    expect(list.scrollBy).toHaveBeenCalledWith({ top: 320 });
    expect(sheet.scrollBy).not.toHaveBeenCalled();
  });

  it("reveals only the part that is cut off", () => {
    const cut = layout(280);
    revealInScroller(cut.row);
    expect(cut.list.scrollBy).toHaveBeenCalledWith({ top: 20 });

    const shown = layout(150);
    revealInScroller(shown.row);
    expect(shown.list.scrollBy).not.toHaveBeenCalled();
  });
});
