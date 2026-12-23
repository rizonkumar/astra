import { describe, expect, it } from "vitest";

import { splitChanges, withStagedParts, type StagedState } from "./staging";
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
