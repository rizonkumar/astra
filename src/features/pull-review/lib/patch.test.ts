import { describe, expect, it } from "vitest";

import { commentableLines, formatPatch, snippetAt } from "./patch";

const PATCH = [
  "@@ -1,3 +1,4 @@ function a() {",
  " one",
  "-two",
  "+two changed",
  "+two and a half",
  " three",
  "@@ -20 +21,2 @@",
  " twenty",
  "+--- looks like a header",
  "\\ No newline at end of file",
].join("\n");

describe("patch", () => {
  it("numbers the new version's lines", () => {
    expect(formatPatch(PATCH).split("\n")).toEqual([
      "@@ -1,3 +1,4 @@ function a() {",
      "    1   one",
      "      - two",
      "    2 + two changed",
      "    3 + two and a half",
      "    4   three",
      "@@ -20 +21,2 @@",
      "   21   twenty",
      "   22 + --- looks like a header",
    ]);
    expect(commentableLines(PATCH)).toBe("1-4, 21-22");
  });

  it("shows the diff up to a line, within its hunk", () => {
    expect(snippetAt(PATCH, 3)!.map((line) => line.text)).toEqual([
      "one",
      "two",
      "two changed",
      "two and a half",
    ]);
    expect(snippetAt(PATCH, 21)!.map((line) => line.text)).toEqual(["twenty"]);
  });

  it("has nothing for a line outside the diff", () => {
    expect(snippetAt(PATCH, 10)).toBeNull();
  });
});
