import { describe, expect, it } from "vitest";

import { sizeForKey } from "@/components/resize-handle";

import { DEFAULT_SIZE, placePanel } from "./panel-size";

const place = (width: number, height: number, size = DEFAULT_SIZE) =>
  placePanel({ width, height }, size);

describe("where the editing panel goes", () => {
  it("is beside a wide page and below a narrow one", () => {
    expect(place(1000, 600)).toMatchObject({ below: false, size: 288 });
    expect(place(500, 600)).toMatchObject({ below: true });
    expect(place(500, 600).size).toBeCloseTo(330);
  });

  it("never lets the page or the panel go away", () => {
    const large = { width: 5_000, share: 1 };
    const small = { width: 0, share: 0 };
    expect(place(1000, 600, large).size).toBe(760);
    expect(place(1000, 600, small).size).toBe(240);
    expect(place(500, 600, large).size).toBe(480);
    expect(place(500, 600, small).size).toBe(160);
    // A pane with no room for both: half each.
    expect(place(500, 200, large).size).toBe(100);
    expect(place(500, 200, small).size).toBe(100);
  });
});

it("resizes from the keyboard: towards the page is larger", () => {
  const top = { size: 300, min: 160, max: 480, side: "top" as const };
  const press = (key: string, shiftKey = false) =>
    sizeForKey({ key, shiftKey }, top);
  expect(press("ArrowUp")).toBe(316);
  expect(press("ArrowDown", true)).toBe(236);
  expect(press("Home")).toBe(160);
  expect(press("End")).toBe(480);
  expect(press("ArrowLeft")).toBeNull();
  expect(
    sizeForKey({ key: "ArrowLeft", shiftKey: false }, { ...top, side: "left" }),
  ).toBe(316);
});
