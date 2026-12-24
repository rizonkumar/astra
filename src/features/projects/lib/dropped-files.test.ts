import { describe, expect, it } from "vitest";

import { byName } from "./dropped-files";

describe("byName", () => {
  it("puts files before folders, and 2 before 10", () => {
    const entries = [
      { name: "assets", isFile: false },
      { name: "page 10.txt", isFile: true },
      { name: "b.txt", isFile: true },
      { name: "page 2.txt", isFile: true },
    ];
    expect(entries.sort(byName).map(({ name }) => name)).toEqual([
      "b.txt",
      "page 2.txt",
      "page 10.txt",
      "assets",
    ]);
  });
});
