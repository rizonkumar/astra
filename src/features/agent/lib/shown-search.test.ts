import { describe, expect, it } from "vitest";

import { shownSearch } from "./shown-search";

describe("shownSearch", () => {
  it("keeps the last results up while the next ones load", () => {
    expect(shownSearch(true, undefined, "old")).toBe("old");
    expect(shownSearch(true, "new", "old")).toBe("new");
  });

  it("drops them once the box is cleared", () => {
    expect(shownSearch(false, "old", "old")).toBeUndefined();
  });
});
