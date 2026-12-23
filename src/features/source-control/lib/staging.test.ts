import { describe, expect, it } from "vitest";

import {
  isStagedWhole,
  splitChanges,
  stagedText,
  withStagedParts,
  type StagedState,
} from "./staging";
import type { GitChange } from "./types";

const change = (path: string, kind: GitChange["kind"] = "modified") => ({
  path,
  kind,
  binary: false,
  conflict: false,
});

const part = (path: string, fields: Partial<StagedState>): StagedState => ({
  path,
  baseSha: "sha",
  stale: false,
  hasStaged: true,
  hasUnstaged: true,
  ...fields,
});

const paths = (changes: GitChange[]) => changes.map(({ path }) => path);

describe("the change lists", () => {
  it("lists a file staged in part on both sides", () => {
    const lists = splitChanges(
      [change("a"), change("b"), change("c")],
      [part("b", {})],
      ({ path }) => path === "a",
    );
    expect(paths(lists.staged)).toEqual(["a", "b"]);
    expect(paths(lists.pending)).toEqual(["b", "c"]);
    expect([...lists.partial]).toEqual(["b"]);
  });

  it("lists a reverted file on both sides while part of it is staged", () => {
    const lists = splitChanges([], [part("a", {})], () => true);
    expect(paths(lists.staged)).toEqual(["a"]);
    expect(paths(lists.pending)).toEqual(["a"]);
  });

  it("never stages a file whole once its staged part is out of date", () => {
    const lists = splitChanges(
      [change("a")],
      [part("a", { stale: true, hasStaged: false })],
      () => true,
    );
    expect(paths(lists.staged)).toEqual([]);
    expect(paths(lists.pending)).toEqual(["a"]);
  });

  it("commits a staged part of a deleted file as an edit", () => {
    const [result] = withStagedParts(
      [change("a", "deleted")],
      [{ path: "a", baseSha: "sha" }],
    );
    expect(result.kind).toBe("modified");
  });
});

describe("what is staged by default", () => {
  const none = new Set<string>();

  it("never takes a file that can hold secrets until it is chosen", () => {
    expect(isStagedWhole(".env", none, none)).toBe(false);
    expect(isStagedWhole("app.ts", none, none)).toBe(true);
    expect(isStagedWhole(".env", none, new Set([".env"]))).toBe(true);
  });

  it("never takes a file the user left out", () => {
    const held = new Set(["app.ts"]);
    expect(isStagedWhole("app.ts", held, new Set(["app.ts"]))).toBe(false);
  });
});

describe("the staged side of a diff", () => {
  const sides = { stagedWhole: true, working: "now", base: "synced" };

  it("shows nothing staged when the staged part is out of date", () => {
    const part = { content: "old part", stale: true };
    expect(stagedText({ ...sides, part })).toBe("synced");
  });

  it("is the staged part, else the whole file or nothing", () => {
    const part = { content: "part", stale: false };
    expect(stagedText({ ...sides, part })).toBe("part");
    expect(stagedText({ ...sides, part: null })).toBe("now");
    expect(stagedText({ ...sides, part: null, stagedWhole: false })).toBe(
      "synced",
    );
  });
});
