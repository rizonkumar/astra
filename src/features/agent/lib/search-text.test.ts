import { describe, expect, it } from "vitest";

import { noMatchText } from "./search-text";

describe("noMatchText", () => {
  it("says nothing matches only when everything was searched", () => {
    expect(noMatchText("auth", false)).toBe("Nothing matches “auth”.");
    expect(noMatchText("auth", true)).not.toContain("Nothing matches");
    expect(noMatchText("auth", true)).toContain("left out");
  });
});
