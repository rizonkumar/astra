import { describe, expect, it } from "vitest";

import {
  bookmarkAt,
  placeBookmarks,
  pruneBookmarks,
  readBookmarks,
  sameBookmarks,
  stepBookmark,
  type FileBookmarks,
} from "./bookmarks";

const mark = (line: number) => ({ line, lines: [`line ${line}`] });
const files: FileBookmarks = {
  b: [mark(4), mark(9)],
  a10: [mark(1)],
  a2: [mark(7)],
  unknown: [mark(1)],
};
const paths: Record<string, string> = {
  b: "b.ts",
  a10: "a10.ts",
  a2: "a2.ts",
};
const placed = placeBookmarks(files, (id) => paths[id]);

describe("bookmarks", () => {
  it("keeps a line and what follows it, cut when long", () => {
    const text = ["one", "x".repeat(500), "three", "four"];
    const at = (line: number) =>
      bookmarkAt(line, text.length, (number) => text[number - 1]);
    expect(at(1).lines).toHaveLength(3);
    expect(at(1).lines[1]).toBe(`${"x".repeat(200)}…`);
    expect(at(4)).toEqual({ line: 4, lines: ["four"] });
    expect(sameBookmarks([at(1)], [at(1)])).toBe(true);
    expect(sameBookmarks([at(1)], [at(4)])).toBe(false);
  });

  it("drops anything saved that isn't a bookmark", () => {
    expect(
      readBookmarks([mark(2), null, { line: 0, lines: [] }, { line: 3 }, "x"]),
    ).toEqual([mark(2)]);
    expect(readBookmarks({})).toEqual([]);
  });

  it("orders by path, then line, without files it doesn't know", () => {
    expect(placed.map(({ path, line }) => `${path}:${line}`)).toEqual([
      "a2.ts:7",
      "a10.ts:1",
      "b.ts:4",
      "b.ts:9",
    ]);
  });

  it("steps across files and starts over at the end", () => {
    const step = (path: string, line: number, direction: 1 | -1) => {
      const found = stepBookmark(placed, { path, line }, direction);
      return `${found?.path}:${found?.line}`;
    };
    expect(step("a2.ts", 7, 1)).toBe("a10.ts:1");
    expect(step("b.ts", 5, 1)).toBe("b.ts:9");
    expect(step("b.ts", 9, 1)).toBe("a2.ts:7");
    expect(step("b.ts", 5, -1)).toBe("b.ts:4");
    expect(step("a2.ts", 1, -1)).toBe("b.ts:9");
    // A file without marks counts from where it would be.
    expect(step("a5.ts", 1, 1)).toBe("a10.ts:1");
    expect(stepBookmark(placed, null, -1)?.line).toBe(9);
    expect(stepBookmark([], null, 1)).toBeNull();
  });

  it("drops the marks of files that are gone", () => {
    const kept = pruneBookmarks(files, (id) => id in paths);
    expect(Object.keys(kept)).toEqual(["b", "a10", "a2"]);
    expect(pruneBookmarks(kept, () => true)).toBe(kept);
  });
});
