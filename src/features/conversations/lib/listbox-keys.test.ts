import { describe, expect, it } from "vitest";

import { isPickKey, listboxStep, stepIndex } from "./listbox-keys";

const key = (name: string, mods: Partial<Record<string, boolean>> = {}) => ({
  key: name,
  shiftKey: false,
  metaKey: false,
  ctrlKey: false,
  ...mods,
});

describe("listboxStep", () => {
  it("moves up for ArrowUp and ⇧Tab, down for ArrowDown", () => {
    expect(listboxStep(key("ArrowUp"))).toBe(-1);
    expect(listboxStep(key("Tab", { shiftKey: true }))).toBe(-1);
    expect(listboxStep(key("ArrowDown"))).toBe(1);
    expect(listboxStep(key("a"))).toBe(0);
  });
});

describe("stepIndex", () => {
  it("wraps in both directions", () => {
    expect(stepIndex(0, -1, 3)).toBe(2);
    expect(stepIndex(2, 1, 3)).toBe(0);
    expect(stepIndex(1, 1, 3)).toBe(2);
  });
});

describe("isPickKey", () => {
  it("picks on plain Enter and Tab only", () => {
    expect(isPickKey(key("Enter"))).toBe(true);
    expect(isPickKey(key("Tab"))).toBe(true);
    expect(isPickKey(key("Enter", { metaKey: true }))).toBe(false);
    expect(isPickKey(key("Enter", { shiftKey: true }))).toBe(false);
    expect(isPickKey(key("Tab", { shiftKey: true }))).toBe(false);
  });
});
