import { describe, expect, it } from "vitest";

import { linePreview } from "../../lib/line-preview";
import { byFile, firstPlace, type PeekPlace } from "./content";

const place = (path: string, line: number): PeekPlace => ({
  path,
  line,
  column: 0,
  length: 1,
  lineText: "x",
  external: false,
});

describe("peek places", () => {
  const places = [place("a.ts", 3), place("b.ts", 1), place("a.ts", 9)];

  it("starts at the next place after the cursor", () => {
    expect(firstPlace(places, "a.ts", 3)).toBe(2);
    expect(firstPlace(places, "a.ts", 1)).toBe(0);
  });

  it("starts elsewhere when nothing follows, and never nowhere", () => {
    expect(firstPlace(places, "a.ts", 9)).toBe(0);
    expect(firstPlace([places[0]], "a.ts", 3)).toBe(0);
  });

  it("groups by file and keeps each place's index", () => {
    expect(byFile(places)).toEqual([
      ["a.ts", [0, 2]],
      ["b.ts", [1]],
    ]);
  });
});

describe("linePreview", () => {
  it("starts where the code does", () => {
    expect(
      linePreview({ lineText: "    run(it)", column: 8, length: 2 }),
    ).toEqual({ before: "run(", match: "it", after: ")" });
  });

  it("cuts a long line so the match stays in view", () => {
    const lineText = `${"x".repeat(100)}name;`;
    const { before, match } = linePreview({ lineText, column: 100, length: 4 });
    expect(before).toBe(`…${"x".repeat(40)}`);
    expect(match).toBe("name");
  });
});
