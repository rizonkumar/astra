import { describe, expect, it } from "vitest";

import { MAX_FAVORITES, toggle } from "./use-model-preferences";

describe("toggle", () => {
  it("adds once and removes", () => {
    expect(toggle(["a"], "b", true)).toEqual(["a", "b"]);
    expect(toggle(["a", "b"], "b", true)).toEqual(["a", "b"]);
    expect(toggle(["a", "b"], "a", false)).toEqual(["b"]);
  });
  it("favourites match the nine ⌘ keys", () => {
    expect(MAX_FAVORITES).toBe(9);
  });
});
