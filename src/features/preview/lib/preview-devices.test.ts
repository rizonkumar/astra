import { describe, expect, it } from "vitest";

import {
  DEFAULT_PREVIEW_SIZE,
  dragPage,
  fitPage,
  MAX_SIDE,
  MIN_SIDE,
  pageSize,
  readPreviewSize,
  sideForKey,
} from "./preview-devices";

const sizeOf = (size: Partial<typeof DEFAULT_PREVIEW_SIZE>) =>
  pageSize({ ...DEFAULT_PREVIEW_SIZE, ...size });

describe("pageSize", () => {
  it("fills the pane, or has the device's size", () => {
    expect(sizeOf({})).toBeNull();
    expect(sizeOf({ device: "phone" })).toEqual({ width: 390, height: 844 });
    expect(sizeOf({ device: "custom", width: 500, height: 600 })).toEqual({
      width: 500,
      height: 600,
    });
  });

  it("turns a phone and a tablet, not a desktop", () => {
    const turned = { rotated: true };
    expect(sizeOf({ ...turned, device: "phone" })).toEqual({
      width: 844,
      height: 390,
    });
    expect(sizeOf({ ...turned, device: "tablet" })?.width).toBe(1180);
    expect(sizeOf({ ...turned, device: "desktop" })?.width).toBe(1280);
  });
});

describe("fitPage", () => {
  const phone = { width: 390, height: 844 };
  it("shrinks to fit but never enlarges", () => {
    expect(fitPage(phone, { width: 2000, height: 2000 }).scale).toBe(1);
    expect(fitPage(phone, { width: 1000, height: 422 }).scale).toBe(0.5);
    expect(
      fitPage({ width: 1280, height: null }, { width: 640, height: 400 }),
    ).toEqual({ width: 1280, height: 800, scale: 0.5 });
  });

  it("holds its scale while an edge is dragged", () => {
    const pane = { width: 1000, height: 1000 };
    expect(fitPage({ width: 500, height: 500 }, pane, 0.5).scale).toBe(0.5);
    expect(fitPage({ width: 4000, height: 500 }, pane, 0.5).scale).toBe(0.25);
  });
});

describe("dragPage", () => {
  const start = { width: 400, height: 800, scale: 0.5 };
  it("keeps the edge under the pointer", () => {
    expect(dragPage(start, "right", { dx: 10, dy: 99 })).toEqual({
      width: 440,
      height: 800,
    });
    expect(dragPage(start, "bottom", { dx: 99, dy: -10 })).toEqual({
      width: 400,
      height: 760,
    });
    expect(dragPage(start, "corner", { dx: 5, dy: 5 })).toEqual({
      width: 420,
      height: 820,
    });
  });

  it("stays in bounds", () => {
    expect(dragPage(start, "corner", { dx: -999, dy: 9999 })).toEqual({
      width: MIN_SIDE,
      height: MAX_SIDE,
    });
  });
});

describe("sideForKey", () => {
  const press = (key: string, shiftKey = false) => ({ key, shiftKey });
  it("moves the edge with the arrows along it only", () => {
    expect(sideForKey(press("ArrowRight"), "right", 400)).toBe(410);
    expect(sideForKey(press("ArrowUp", true), "bottom", 400)).toBe(350);
    expect(sideForKey(press("ArrowUp"), "right", 400)).toBeNull();
    expect(sideForKey(press("Home"), "right", 400)).toBe(MIN_SIDE);
    expect(sideForKey(press("ArrowLeft"), "right", MIN_SIDE)).toBe(MIN_SIDE);
  });
});

describe("readPreviewSize", () => {
  it("makes anything saved usable", () => {
    expect(readPreviewSize(undefined)).toEqual(DEFAULT_PREVIEW_SIZE);
    expect(
      readPreviewSize({ device: "toString", width: "9", height: 1e9 }),
    ).toEqual({ ...DEFAULT_PREVIEW_SIZE, height: MAX_SIDE });
    expect(readPreviewSize({ device: "tablet", rotated: true })).toMatchObject({
      device: "tablet",
      rotated: true,
    });
  });
});
