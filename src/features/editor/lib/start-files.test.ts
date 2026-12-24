import { describe, expect, it } from "vitest";

import type { Id } from "../../../../convex/_generated/dataModel";
import { changedCandidates, recentStartFiles } from "./start-files";

const id = (value: string) => value as Id<"files">;
const path = (value: string) => value.split("/").map((name) => ({ name }));

describe("recentStartFiles", () => {
  it("lists what exists, in order, and reports what is gone", () => {
    const { rows, gone } = recentStartFiles(
      [id("a"), id("b"), id("c"), id("d")],
      {
        a: path("src/a.ts"),
        b: [],
        c: new Error("no access"),
        d: path("d.ts"),
      },
      new Set(),
    );
    expect(rows).toEqual([
      { fileId: "a", path: "src/a.ts" },
      { fileId: "d", path: "d.ts" },
    ]);
    expect(gone).toEqual(["b"]);
  });

  it("holds a place for each file that is loading, five at most", () => {
    const ids = ["1", "2", "3", "4", "5", "6"].map(id);
    expect(recentStartFiles(ids, {}, new Set()).rows).toEqual(
      Array.from({ length: 5 }),
    );
  });

  it("leaves out files the viewed branch deleted", () => {
    const results = { a: path("a.ts"), b: path("b.ts") };
    const { rows, gone } = recentStartFiles(
      [id("a"), id("b")],
      results,
      new Set(["a.ts"]),
    );
    expect(rows).toEqual([{ fileId: "b", path: "b.ts" }]);
    expect(gone).toEqual([]);
  });
});

describe("changedCandidates", () => {
  it("skips the recent ones and stops at five", () => {
    const paths = ["a", "b", "c", "d", "e", "f", "g"];
    const recent = [{ fileId: id("1"), path: "b" }, undefined];
    expect(changedCandidates(paths, recent)).toEqual(["a", "c", "d", "e", "f"]);
  });
});
