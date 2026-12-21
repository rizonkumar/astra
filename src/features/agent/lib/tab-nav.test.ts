import { describe, expect, it } from "vitest";

import { tabForKey } from "./tab-nav";

const tabs = ["a", "b", "c"];

describe("tabForKey", () => {
  it("steps with wrap-around", () => {
    expect(tabForKey(tabs, 0, "ArrowRight")).toBe("b");
    expect(tabForKey(tabs, 2, "ArrowRight")).toBe("a");
    expect(tabForKey(tabs, 0, "ArrowLeft")).toBe("c");
  });

  it("jumps to the ends", () => {
    expect(tabForKey(tabs, 1, "Home")).toBe("a");
    expect(tabForKey(tabs, 1, "End")).toBe("c");
  });

  it("ignores other keys and empty lists", () => {
    expect(tabForKey(tabs, 1, "Enter")).toBeNull();
    expect(tabForKey([], 0, "Home")).toBeNull();
  });
});
