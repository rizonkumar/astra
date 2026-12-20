import { describe, expect, it } from "vitest";

import {
  MINIMAP,
  blockHeightDev,
  charWidthDev,
  columnX,
  columnsOf,
  computeLayout,
  dragScrollTop,
  innerWidth,
  lineAtY,
  rowHeightDev,
  rowTopDev,
  shouldCollapse,
  visibleColumns,
  type LayoutInput,
} from "@/features/editor/extensions/minimap/layout";

/** An editor 800px tall with 20px lines (40 visible lines). */
const editor = (
  lines: number,
  scrollTop: number,
  overrides: Partial<LayoutInput> = {},
): LayoutInput => {
  const lineHeight = 20;
  const paneHeight = 800;
  const maxScrollTop = Math.max(0, lines * lineHeight - paneHeight);
  return {
    lines,
    paneHeight,
    topLine: scrollTop / lineHeight,
    visibleLines: paneHeight / lineHeight,
    scrollTop,
    maxScrollTop,
    size: "proportional",
    dpr: 2,
    ...overrides,
  };
};

describe("minimap geometry", () => {
  it("keeps the strip 64–80px wide and fits 120 block columns", () => {
    expect(MINIMAP.width).toBeGreaterThanOrEqual(64);
    expect(MINIMAP.width).toBeLessThanOrEqual(80);
    expect(innerWidth()).toBe(60);
    expect(visibleColumns("blocks")).toBe(120);
    // Text mode draws a CSS pixel per character, so fewer columns fit.
    expect(visibleColumns("text")).toBe(60);
    expect(visibleColumns("blocks", 1000)).toBe(MINIMAP.maxColumns);
  });

  it("uses whole device pixels for rows and leaves a gap under each block", () => {
    expect(rowHeightDev(100, 800, "proportional", 2)).toBe(4);
    expect(rowHeightDev(100, 800, "proportional", 1)).toBe(2);
    expect(rowHeightDev(100, 800, "proportional", 1.5)).toBe(3);
    expect(blockHeightDev(4)).toBe(3);
    expect(blockHeightDev(2)).toBe(1);
    expect(blockHeightDev(1)).toBe(1);
  });

  it("shrinks rows to fit only when the file is taller than the pane", () => {
    expect(rowHeightDev(100, 800, "fit", 2)).toBe(4);
    expect(rowHeightDev(10_000, 800, "fit", 2)).toBeCloseTo(0.16);
  });

  it("maps columns to device pixels", () => {
    expect(charWidthDev("blocks", 2)).toBe(1);
    expect(charWidthDev("blocks", 1)).toBe(1);
    expect(charWidthDev("text", 2)).toBe(2);
    expect(columnX(10, "blocks", 2)).toBe(10);
    expect(columnX(10, "blocks", 1)).toBe(5);
    expect(columnX(10, "text", 2)).toBe(20);
  });

  it("expands tabs and stops at the column cap", () => {
    expect(columnsOf("\tab", 4, 120)).toEqual([0, 4, 5]);
    expect(columnsOf("a\tb", 4, 120)).toEqual([0, 1, 4]);
    expect(columnsOf("x".repeat(200), 2, 120)).toHaveLength(120);
  });
});

describe("computeLayout", () => {
  it("does not scroll a short file and puts the slider over the visible lines", () => {
    const layout = computeLayout(editor(100, 400));
    expect(layout.scrolls).toBe(false);
    expect(layout.scroll).toBe(0);
    expect(layout.sliderTop).toBe(20 * 2);
    expect(layout.sliderHeight).toBe(40 * 2);
    expect(layout.firstLine).toBe(0);
    expect(layout.endLine).toBe(100);
  });

  it("keeps a tiny file at full scale", () => {
    const layout = computeLayout(editor(12, 0));
    expect(layout.rowHeight).toBe(2);
    expect(layout.endLine).toBe(12);
    expect(layout.scrolls).toBe(false);
  });

  it("scrolls proportionally when the minimap is taller than the pane", () => {
    const lines = 10_000;
    const top = computeLayout(editor(lines, 0));
    expect(top.scrolls).toBe(true);
    expect(top.sliderTop).toBe(0);
    expect(top.scroll).toBe(0);

    const end = editor(lines, 0);
    const bottom = computeLayout({
      ...end,
      scrollTop: end.maxScrollTop,
      topLine: lines - 40,
    });
    expect(bottom.sliderTop).toBeCloseTo(800 - bottom.sliderHeight);
    // The last rows end at the bottom of the pane.
    expect(bottom.scroll + 800).toBeCloseTo(lines * 2, 0);

    const middle = computeLayout({
      ...end,
      scrollTop: end.maxScrollTop / 2,
      topLine: end.maxScrollTop / 2 / 20,
    });
    expect(middle.sliderTop).toBeCloseTo((800 - middle.sliderHeight) / 2);
    // The slider sits over the rows of the lines it stands for.
    const sliderLine = (middle.sliderTop + middle.scroll) / middle.rowHeight;
    expect(Math.abs(sliderLine - end.maxScrollTop / 2 / 20)).toBeLessThan(1);
  });

  it("only lists the lines that have a row in the pane", () => {
    const end = editor(10_000, 0);
    const layout = computeLayout({
      ...end,
      scrollTop: 100_000,
      topLine: 5_000,
    });
    expect(layout.endLine - layout.firstLine).toBeLessThanOrEqual(800 / 2 + 2);
    expect(rowTopDev(layout.firstLine, layout)).toBeLessThanOrEqual(0);
  });

  it("fits a long file into the pane in fit mode", () => {
    const layout = computeLayout(editor(10_000, 0, { size: "fit" }));
    expect(layout.scrolls).toBe(false);
    expect(layout.rowHeight * 10_000).toBeCloseTo(800);
    expect(layout.endLine).toBe(10_000);
    expect(layout.sliderHeight).toBe(MINIMAP.minSliderHeight);
  });

  it("finds the line under a click", () => {
    const layout = computeLayout(editor(100, 0));
    expect(lineAtY(0, layout, 100)).toBe(0);
    expect(lineAtY(21, layout, 100)).toBe(10);
    expect(lineAtY(5_000, layout, 100)).toBe(99);
  });
});

describe("dragScrollTop", () => {
  it("moves the editor one line per row in a file that fits", () => {
    const layout = computeLayout(editor(100, 0));
    // One row (2px) is one 20px line.
    expect(dragScrollTop(0, 2, layout, 1200)).toBeCloseTo(20);
    expect(dragScrollTop(0, -10, layout, 1200)).toBe(0);
    expect(dragScrollTop(0, 10_000, layout, 1200)).toBe(1200);
  });

  it("drags the full track to the end of a long file", () => {
    const input = editor(10_000, 0);
    const layout = computeLayout(input);
    const track = 800 - layout.sliderHeight;
    expect(dragScrollTop(0, track, layout, input.maxScrollTop)).toBeCloseTo(
      input.maxScrollTop,
    );
  });

  it("does nothing when the editor cannot scroll", () => {
    const layout = computeLayout(editor(10, 0));
    expect(dragScrollTop(0, 50, layout, 0)).toBe(0);
  });
});

describe("shouldCollapse", () => {
  it("hides on narrow windows and very narrow editors", () => {
    expect(shouldCollapse(600, 1440)).toBe(false);
    expect(shouldCollapse(600, 1024)).toBe(false);
    expect(shouldCollapse(390, 390)).toBe(true);
    expect(shouldCollapse(800, 899)).toBe(true);
    expect(shouldCollapse(300, 1440)).toBe(true);
    // Not measured yet: keep it.
    expect(shouldCollapse(0, 1440)).toBe(false);
  });
});
