import { describe, expect, it } from "vitest";

import { matchesQuery } from "./palette";

describe("matchesQuery", () => {
  it("needs every word, in any order and case", () => {
    expect(matchesQuery("log fix", "Fix the Login page")).toBe(true);
    expect(matchesQuery("shop log", "Login page", "My Shop")).toBe(true);
    expect(matchesQuery("billing", "Fix the Login page")).toBe(false);
  });

  it("matches everything when nothing is typed", () => {
    expect(matchesQuery("  ", "Anything")).toBe(true);
  });
});
