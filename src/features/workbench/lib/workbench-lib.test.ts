import { describe, expect, it } from "vitest";

import type { Id } from "../../../../convex/_generated/dataModel";
import { fuzzyMatch, highlightRuns } from "./fuzzy";
import { goToLineHint, parseTarget } from "./go-to-line";
import { buildProjectPaths } from "./project-paths";

const id = (value: string) => value as Id<"files">;

describe("buildProjectPaths", () => {
  it("joins folder names into paths and sorts them", () => {
    const paths = buildProjectPaths([
      { _id: id("b"), name: "page.tsx", type: "file", parentId: id("a") },
      { _id: id("a"), name: "app", type: "folder" },
      { _id: id("c"), name: "README.md", type: "file" },
    ]);
    expect(paths.map((file) => file.path)).toEqual([
      "app/page.tsx",
      "README.md",
    ]);
    expect(paths[0].nameStart).toBe("app/".length);
  });

  it("leaves no leading slash when the parent has not loaded yet", () => {
    const [file] = buildProjectPaths([
      { _id: id("b"), name: "foo.ts", type: "file", parentId: id("missing") },
    ]);
    expect(file.path).toBe("foo.ts");
    expect(file.nameStart).toBe(0);
  });

  it("survives a parent cycle", () => {
    const paths = buildProjectPaths([
      { _id: id("a"), name: "a", type: "folder", parentId: id("b") },
      { _id: id("b"), name: "b", type: "folder", parentId: id("a") },
      { _id: id("f"), name: "f.ts", type: "file", parentId: id("a") },
    ]);
    expect(paths).toHaveLength(1);
    expect(paths[0].path.endsWith("f.ts")).toBe(true);
  });

  it("handles deep nesting", () => {
    const entries = Array.from({ length: 5_000 }, (_, i) => ({
      _id: id(`d${i}`),
      name: `d${i}`,
      type: "folder" as const,
      parentId: i === 0 ? undefined : id(`d${i - 1}`),
    }));
    const [file] = buildProjectPaths([
      ...entries,
      {
        _id: id("x"),
        name: "x.ts",
        type: "file",
        parentId: id("d4999"),
      },
    ]);
    expect(file.path.startsWith("d0/d1/")).toBe(true);
    expect(file.path.endsWith("/d4999/x.ts")).toBe(true);
  });
});

describe("highlightRuns", () => {
  it("marks the letters that matched, also after an emoji", () => {
    const path = "docs/🚀 plan.md";
    const { indices } = fuzzyMatch("plan", path, 5)!;
    expect(highlightRuns("🚀 plan.md", new Set(indices), 5)).toEqual([
      { text: "🚀 ", isMatch: false },
      { text: "plan", isMatch: true },
      { text: ".md", isMatch: false },
    ]);
  });
});

describe("fuzzyMatch", () => {
  it("returns null when characters are missing", () => {
    expect(fuzzyMatch("xyz", "src/app.ts")).toBeNull();
  });

  it("ranks a file-name match above a path-only match", () => {
    const inName = fuzzyMatch("app", "src/app.ts", 4);
    const inPath = fuzzyMatch("app", "app/src/x.ts", 8);
    expect(inName).not.toBeNull();
    expect(inPath).not.toBeNull();
    expect(inName!.score).toBeGreaterThan(inPath!.score);
  });

  it("falls back to the whole path", () => {
    const match = fuzzyMatch("srcapp", "src/app.ts", 4);
    expect(match?.indices[0]).toBe(0);
  });

  it("matches everything for an empty query", () => {
    expect(fuzzyMatch("  ", "a")).toEqual({ score: 0, indices: [] });
  });
});

describe("go to line", () => {
  it("parses line and column", () => {
    expect(parseTarget("12", 100)).toEqual({ line: 12, column: 0 });
    expect(parseTarget(" 12 : 4 ", 100)).toEqual({ line: 12, column: 3 });
    expect(parseTarget("12,1", 100)).toEqual({ line: 12, column: 0 });
  });

  it("rejects out-of-range and malformed input", () => {
    expect(parseTarget("0", 100)).toBeNull();
    expect(parseTarget("101", 100)).toBeNull();
    expect(parseTarget("abc", 100)).toBeNull();
    expect(parseTarget("1:2:3", 100)).toBeNull();
  });

  it("describes what Enter will do", () => {
    expect(goToLineHint(0, false, null, 1)).toMatch(/Open a text file/);
    expect(goToLineHint(10, true, null, 1)).toBe(
      "Enter a line between 1 and 10.",
    );
    expect(goToLineHint(10, false, { line: 3, column: 4 }, 1)).toBe(
      "Go to line 3, column 5.",
    );
    expect(goToLineHint(10, false, null, 7)).toBe("Current line 7 of 10.");
  });
});
