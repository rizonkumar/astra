import { describe, expect, it } from "vitest";

import { normalizePath, pathDepth, splitPath } from "../../convex/lib/paths";
import {
  shortRelativeTime,
  timeBucket,
} from "@/features/agent/lib/relative-time";
import { formatUsage } from "@/features/conversations/lib/usage";
import { parseGithubUrl } from "@/features/projects/lib/github-url";
import { fuzzyMatch } from "@/features/workbench/lib/fuzzy";
import { diffLines, diffStats, splitLines, toRows } from "@/lib/diff";

describe("normalizePath / splitPath / pathDepth", () => {
  it("normalizes slashes, dots and backslashes", () => {
    expect(normalizePath(" ./src//app/ ")).toBe("src/app");
    expect(normalizePath("src\\lib\\a.ts")).toBe("src/lib/a.ts");
  });

  it("rejects empty paths and traversal", () => {
    expect(() => normalizePath("  /./ ")).toThrow("Path cannot be empty");
    expect(() => normalizePath("src/../../etc")).toThrow('".." is not allowed');
  });

  it("splits into parent and name", () => {
    expect(splitPath("a.ts")).toEqual({ parentPath: null, name: "a.ts" });
    expect(splitPath("src/lib/a.ts")).toEqual({
      parentPath: "src/lib",
      name: "a.ts",
    });
    expect(pathDepth("src/lib/a.ts")).toBe(3);
  });
});

describe("parseGithubUrl", () => {
  it.each([
    ["https://github.com/vercel/next.js", { owner: "vercel", repo: "next.js" }],
    ["github.com/a/b.git", { owner: "a", repo: "b" }],
    ["https://www.github.com/a/b/", { owner: "a", repo: "b" }],
    [
      "https://github.com/a/b/tree/feature%2Fx",
      { owner: "a", repo: "b", branch: "feature/x" },
    ],
    ["https://github.com/a/b?tab=readme", { owner: "a", repo: "b" }],
  ])("%s", (url, expected) => {
    expect(parseGithubUrl(url)).toEqual({ branch: undefined, ...expected });
  });

  it.each(["https://gitlab.com/a/b", "github.com/a", "not a url", ""])(
    "rejects %j",
    (url) => {
      expect(parseGithubUrl(url)).toBeNull();
    },
  );
});

describe("fuzzyMatch", () => {
  it("matches subsequences case-insensitively, with indices", () => {
    expect(fuzzyMatch("BTN", "button.tsx")?.indices).toEqual([0, 2, 5]);
    expect(fuzzyMatch("xyz", "button.tsx")).toBeNull();
  });

  it("matches everything for an empty query", () => {
    expect(fuzzyMatch("  ", "a")).toEqual({ score: 0, indices: [] });
  });

  it("ranks prefixes and word starts above scattered matches", () => {
    const prefix = fuzzyMatch("page", "page.tsx")!.score;
    const scattered = fuzzyMatch("page", "packages/engine.ts")!.score;
    expect(prefix).toBeGreaterThan(scattered);
  });

  it("prefers a match in the file name part", () => {
    const path = "src/app/page.tsx";
    const inName = fuzzyMatch("pa", path, path.lastIndexOf("/") + 1)!;
    expect(inName.indices[0]).toBeGreaterThanOrEqual(path.lastIndexOf("/") + 1);
  });
});

describe("diff", () => {
  it("splits text into lines, treating empty as none", () => {
    expect(splitLines(undefined)).toEqual([]);
    expect(splitLines("")).toEqual([]);
    expect(splitLines("a\r\nb\n")).toEqual(["a", "b", ""]);
  });

  it("numbers context, added and removed lines", () => {
    const lines = diffLines(["a", "b", "c"], ["a", "B", "c", "d"]);
    expect(lines).toEqual([
      { type: "context", text: "a", oldNo: 1, newNo: 1 },
      { type: "del", text: "b", oldNo: 2 },
      { type: "add", text: "B", newNo: 2 },
      { type: "context", text: "c", oldNo: 3, newNo: 3 },
      { type: "add", text: "d", newNo: 4 },
    ]);
    expect(diffStats(lines)).toEqual({ added: 2, removed: 1 });
  });

  it("handles added and deleted files", () => {
    expect(diffStats(diffLines([], ["x", "y"]))).toEqual({
      added: 2,
      removed: 0,
    });
    expect(diffStats(diffLines(["x"], []))).toEqual({ added: 0, removed: 1 });
    expect(diffLines(["same"], ["same"])).toEqual([
      { type: "context", text: "same", oldNo: 1, newNo: 1 },
    ]);
  });

  it("folds long unchanged runs into gaps", () => {
    const before = Array.from({ length: 20 }, (_, i) => `line ${i}`);
    const after = [...before];
    after[10] = "changed";
    const rows = toRows(diffLines(before, after), 2);
    expect(rows[0]).toEqual({ kind: "gap", hidden: 8 });
    expect(rows.at(-1)).toEqual({ kind: "gap", hidden: 7 });
    expect(rows.filter((r) => r.kind === "line")).toHaveLength(6);
  });
});

describe("shortRelativeTime / timeBucket", () => {
  const now = new Date(2026, 5, 15, 12).getTime();
  const MIN = 60_000;
  const DAY = 24 * 60 * MIN;

  it.each([
    [30_000, "now"],
    [5 * MIN, "5m"],
    [24 * 60 * MIN - 1, "23h"],
    [7 * DAY, "7d"],
    [45 * DAY, "1mo"],
    [800 * DAY, "2y"],
  ])("%d ms → %s", (elapsed, expected) => {
    expect(shortRelativeTime(now - elapsed, now)).toBe(expected);
  });

  it("buckets by local calendar day", () => {
    expect(timeBucket(new Date(2026, 5, 15, 0, 0).getTime(), now)).toBe(
      "recent",
    );
    expect(timeBucket(new Date(2026, 5, 14, 23, 59).getTime(), now)).toBe(
      "yesterday",
    );
    expect(timeBucket(new Date(2026, 5, 13, 23, 59).getTime(), now)).toBe(
      "earlier",
    );
  });
});

describe("formatUsage", () => {
  it("shows tokens and an estimated cost", () => {
    expect(formatUsage({ inputTokens: 12_000, outputTokens: 400 })).toBe(
      "12.4k tokens",
    );
    expect(
      formatUsage({ inputTokens: 900, outputTokens: 100, costUsd: 0.0042 }),
    ).toBe("1k tokens · $0.004");
    expect(
      formatUsage({ inputTokens: 1, outputTokens: 1, costUsd: 0.0001 }),
    ).toBe("2 tokens · <$0.001");
    expect(formatUsage({ inputTokens: 1, outputTokens: 1, costUsd: 0 })).toBe(
      "2 tokens · $0",
    );
    expect(
      formatUsage({ inputTokens: 1, outputTokens: 1, costUsd: 12.5 }),
    ).toBe("2 tokens · $12.50");
  });
});
