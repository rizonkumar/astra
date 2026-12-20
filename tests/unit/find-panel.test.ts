import { SearchQuery } from "@codemirror/search";
import { EditorState } from "@codemirror/state";
import { describe, expect, it } from "vitest";

import {
  countLabel,
  countMatches,
  currentMatch,
} from "@/features/editor/extensions/find-panel";

const state = EditorState.create({ doc: "foo bar foo\nFoo food" });

describe("countMatches", () => {
  it("finds every match in order", () => {
    const { from, to, capped } = countMatches(
      new SearchQuery({ search: "foo" }),
      state,
    );
    expect(from).toEqual([0, 8, 12, 16]);
    expect(to).toEqual([3, 11, 15, 19]);
    expect(capped).toBe(false);
  });

  it("follows case and whole-word options", () => {
    const exact = countMatches(
      new SearchQuery({ search: "foo", caseSensitive: true, wholeWord: true }),
      state,
    );
    expect(exact.from).toEqual([0, 8]);
  });

  it("stops at the cap", () => {
    const { from, capped } = countMatches(
      new SearchQuery({ search: "o" }),
      state,
      3,
    );
    expect(from).toHaveLength(3);
    expect(capped).toBe(true);
  });

  it("counts nothing for an invalid regexp", () => {
    const { from } = countMatches(
      new SearchQuery({ search: "(", regexp: true }),
      state,
    );
    expect(from).toEqual([]);
  });
});

describe("currentMatch", () => {
  const matches = { from: [0, 8, 12], to: [3, 11, 15] };
  it("is the 1-based match the selection covers", () => {
    expect(currentMatch(matches, 8, 11)).toBe(2);
    expect(currentMatch(matches, 12, 15)).toBe(3);
  });
  it("is 0 off a match", () => {
    expect(currentMatch(matches, 4, 4)).toBe(0);
    expect(currentMatch(matches, 8, 10)).toBe(0);
  });
});

describe("countLabel", () => {
  it("reads like VS Code", () => {
    expect(countLabel(0, 0, false)).toBe("No results");
    expect(countLabel(12, 3, false)).toBe("3 of 12");
    expect(countLabel(1, 0, false)).toBe("1 result");
    expect(countLabel(12, 0, false)).toBe("12 results");
    expect(countLabel(10000, 2, true)).toBe("2 of 10000+");
  });
});
