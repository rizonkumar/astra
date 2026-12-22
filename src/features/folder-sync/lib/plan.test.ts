import { describe, expect, it } from "vitest";

import type { Snapshot } from "./handle-store";
import { changedInFlint, planSync } from "./plan";

const snapshot: Snapshot = {
  "same.ts": { flint: "a", mtime: 1, size: 1 },
  "flint-edit.ts": { flint: "a", mtime: 1, size: 1 },
  "disk-edit.ts": { flint: "a", mtime: 1, size: 1 },
  "both-edit.ts": { flint: "a", mtime: 1, size: 1 },
  "flint-deleted.ts": { flint: "a", mtime: 1, size: 1 },
  "disk-deleted.ts": { flint: "a", mtime: 1, size: 1 },
  "deleted-edited.ts": { flint: "a", mtime: 1, size: 1 },
  "both-deleted.ts": { flint: "a", mtime: 1, size: 1 },
};

const flint = new Map([
  ["same.ts", { key: "a" }],
  ["flint-edit.ts", { key: "b" }],
  ["disk-edit.ts", { key: "a" }],
  ["both-edit.ts", { key: "b" }],
  ["disk-deleted.ts", { key: "a" }],
  ["deleted-edited.ts", { key: "b" }],
  ["new-in-flint.ts", { key: "n" }],
  ["new-both.ts", { key: "n" }],
]);

const disk = new Map([
  ["same.ts", { mtime: 1, size: 1 }],
  ["flint-edit.ts", { mtime: 1, size: 1 }],
  ["disk-edit.ts", { mtime: 2, size: 1 }],
  ["both-edit.ts", { mtime: 2, size: 3 }],
  ["flint-deleted.ts", { mtime: 1, size: 1 }],
  ["new-on-disk.ts", { mtime: 5, size: 5 }],
  ["new-both.ts", { mtime: 5, size: 5 }],
  ["huge.bin", { mtime: 5, size: 5, tooLarge: true }],
]);

describe("a file over the size limit", () => {
  const big = { mtime: 1, size: 9, tooLarge: true };
  const known: Snapshot = { "big.bin": { flint: "a", mtime: 1, size: 9 } };
  const plan = (disk: typeof big, key?: string) =>
    planSync({
      snapshot: known,
      flint: new Map(key ? [["big.bin", { key }]] : []),
      disk: new Map([["big.bin", disk]]),
    });

  it("that Flint wrote is updated and deleted, but not once edited on disk", () => {
    expect(plan(big, "b")).toEqual([{ kind: "push", path: "big.bin" }]);
    expect(plan(big)).toEqual([{ kind: "deleteDisk", path: "big.bin" }]);
    expect(plan({ ...big, mtime: 2 })).toEqual([]);
  });
});

describe("planSync", () => {
  it("decides each path from Flint, disk and the last sync", () => {
    const byPath = Object.fromEntries(
      planSync({ snapshot, flint, disk }).map((action) => [
        action.path,
        action,
      ]),
    );
    expect(byPath["same.ts"]).toBeUndefined();
    expect(byPath["huge.bin"]).toBeUndefined();
    expect(byPath["flint-edit.ts"].kind).toBe("push");
    expect(byPath["disk-edit.ts"].kind).toBe("pull");
    expect(byPath["both-edit.ts"].kind).toBe("compare");
    expect(byPath["flint-deleted.ts"].kind).toBe("deleteDisk");
    expect(byPath["disk-deleted.ts"].kind).toBe("deleteFlint");
    expect(byPath["deleted-edited.ts"]).toEqual({
      kind: "conflict",
      path: "deleted-edited.ts",
      reason: "deleted-on-disk",
    });
    expect(byPath["both-deleted.ts"].kind).toBe("forget");
    expect(byPath["new-in-flint.ts"].kind).toBe("push");
    expect(byPath["new-on-disk.ts"].kind).toBe("pull");
    expect(byPath["new-both.ts"].kind).toBe("compare");
  });

  it("flags a disk edit to a file Flint deleted", () => {
    const actions = planSync({
      snapshot: { "x.ts": { flint: "a", mtime: 1, size: 1 } },
      flint: new Map(),
      disk: new Map([["x.ts", { mtime: 9, size: 1 }]]),
    });
    expect(actions).toEqual([
      { kind: "conflict", path: "x.ts", reason: "deleted-in-flint" },
    ]);
  });

  it("only plans the given paths", () => {
    const actions = planSync({
      snapshot,
      flint,
      disk,
      paths: ["flint-edit.ts"],
    });
    expect(actions).toEqual([{ kind: "push", path: "flint-edit.ts" }]);
  });
});

describe("changedInFlint", () => {
  it("lists edits, new files and deletions", () => {
    expect([...changedInFlint(snapshot, flint)].sort()).toEqual(
      [
        "both-deleted.ts",
        "both-edit.ts",
        "deleted-edited.ts",
        "flint-deleted.ts",
        "flint-edit.ts",
        "new-both.ts",
        "new-in-flint.ts",
      ].sort(),
    );
  });
});
