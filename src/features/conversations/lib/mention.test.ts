import { describe, expect, it } from "vitest";

import { findMention } from "./mention";

describe("findMention", () => {
  it("finds a mention being typed before the caret", () => {
    expect(findMention("fix @src/ap", 11)).toEqual({
      start: 4,
      query: "src/ap",
    });
  });

  it("finds a bare @ at the start", () => {
    expect(findMention("@", 1)).toEqual({ start: 0, query: "" });
  });

  it("ignores an @ inside a word and text after the caret", () => {
    expect(findMention("me@host", 7)).toBeNull();
    expect(findMention("fix @src and more", 8)).toEqual({
      start: 4,
      query: "src",
    });
  });
});
