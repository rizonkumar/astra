import { expect, it } from "vitest";

import { fitZoom, MAX_ZOOM, MIN_ZOOM, zoomBy } from "./zoom";

it("fits the whole diagram in the view", () => {
  const view = { width: 800, height: 400 };
  expect(fitZoom({ width: 1600, height: 400 }, view)).toBe(0.5);
  expect(fitZoom({ width: 400, height: 1600 }, view)).toBe(0.25);
  // A small one isn't blown up to fill it.
  expect(fitZoom({ width: 40, height: 40 }, view)).toBe(1.5);
  // Not laid out yet.
  expect(fitZoom({ width: 40, height: 40 }, { width: 0, height: 0 })).toBe(1);
});

it("zooms in steps and stops at the ends", () => {
  expect(zoomBy(1, 1)).toBe(1.25);
  expect(zoomBy(zoomBy(1, 1), -1)).toBe(1);
  expect(zoomBy(MAX_ZOOM, 1)).toBe(MAX_ZOOM);
  expect(zoomBy(MIN_ZOOM, -1)).toBe(MIN_ZOOM);
});
