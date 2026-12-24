import { expect, it } from "vitest";

import {
  fitZoom,
  inlineScale,
  MAX_ZOOM,
  MIN_ZOOM,
  startZoom,
  zoomBy,
} from "./zoom";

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

it("shrinks a diagram in a reply only as far as it can be read", () => {
  // It fits, or nearly does.
  expect(inlineScale({ width: 300, height: 200 }, 320)).toBe(1);
  expect(inlineScale({ width: 400, height: 200 }, 320)).toBe(0.8);
  // Too wide for a phone: it scrolls, and has room again on a desktop.
  expect(inlineScale({ width: 1200, height: 900 }, 320)).toBe(0.75);
  expect(inlineScale({ width: 800, height: 200 }, 700)).toBe(0.875);
  // A tall one fits the height where there is width to spare, not on a phone.
  expect(inlineScale({ width: 300, height: 896 }, 700)).toBe(0.5);
  expect(inlineScale({ width: 300, height: 896 }, 320)).toBe(0.75);
  // Not laid out yet.
  expect(inlineScale({ width: 1200, height: 100 }, 0)).toBe(1);
});

it("opens a wide diagram at a readable size on a phone", () => {
  const phone = { width: 320, height: 600 };
  expect(startZoom({ width: 1280, height: 400 }, phone)).toBe(0.75);
  expect(startZoom({ width: 300, height: 400 }, phone)).toBeNull();
  expect(
    startZoom({ width: 5000, height: 400 }, { width: 1200, height: 800 }),
  ).toBeNull();
});
