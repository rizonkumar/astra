import { describe, expect, it } from "vitest";

import { nextFocusIndex } from "./thread-focus";

describe("nextFocusIndex", () => {
  it("jumps to the ends", () => {
    expect(nextFocusIndex("Home", 3, 5)).toBe(0);
    expect(nextFocusIndex("End", 1, 5)).toBe(4);
  });

  it("starts at the first link for ↓ and the last for ↑ when none has focus", () => {
    expect(nextFocusIndex("ArrowDown", -1, 5)).toBe(0);
    expect(nextFocusIndex("ArrowUp", -1, 5)).toBe(4);
  });

  it("steps without wrapping", () => {
    expect(nextFocusIndex("ArrowDown", 1, 5)).toBe(2);
    expect(nextFocusIndex("ArrowUp", 1, 5)).toBe(0);
    expect(nextFocusIndex("ArrowUp", 0, 5)).toBe(0);
    expect(nextFocusIndex("ArrowDown", 4, 5)).toBe(4);
  });
});
