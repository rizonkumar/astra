import type { KeyboardEvent } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { handleRadiogroupKeyDown } from "./tablist";

afterEach(() => vi.unstubAllGlobals());

/** Presses `key` with radio `from` of three focused; says which got focus. */
const press = (key: string, from: number) => {
  const focused: number[] = [];
  const radios = [0, 1, 2].map((index) => ({
    focus: () => focused.push(index),
  }));
  vi.stubGlobal("document", { activeElement: radios[from] });
  const preventDefault = vi.fn();
  handleRadiogroupKeyDown({
    key,
    preventDefault,
    currentTarget: { querySelectorAll: () => radios },
  } as unknown as KeyboardEvent<HTMLElement>);
  return { focused: focused[0], handled: preventDefault.mock.calls.length > 0 };
};

describe("handleRadiogroupKeyDown", () => {
  it("moves focus with either pair of arrows and wraps", () => {
    expect(press("ArrowRight", 0).focused).toBe(1);
    expect(press("ArrowDown", 2).focused).toBe(0);
    expect(press("ArrowLeft", 0).focused).toBe(2);
    expect(press("ArrowUp", 1).focused).toBe(0);
  });

  it("leaves other keys, and focus outside the group, alone", () => {
    expect(press(" ", 0)).toEqual({ focused: undefined, handled: false });
    expect(press("ArrowRight", -1)).toEqual({
      focused: undefined,
      handled: false,
    });
  });
});
