import { describe, expect, it } from "vitest";

import {
  newlyNeedingAttention,
  statusesOf,
  titleWithCount,
  type ThreadStatus,
  type WatchedThread,
} from "./attention";

const thread = (id: string, status: ThreadStatus) =>
  ({ _id: id, projectId: "p", title: id, status }) as WatchedThread;

const changes = (from: ThreadStatus, to: ThreadStatus) =>
  newlyNeedingAttention(statusesOf([thread("a", from)]), [thread("a", to)])
    .length === 1;

describe("newlyNeedingAttention", () => {
  it.each([
    ["processing", "completed"],
    ["processing", "failed"],
    ["processing", "waiting"],
    ["waiting", "completed"],
    ["waiting", "failed"],
  ] as const)("announces %s → %s", (from, to) => {
    expect(changes(from, to)).toBe(true);
  });

  it.each([
    ["processing", "processing"],
    ["waiting", "waiting"],
    ["waiting", "processing"],
    ["processing", "cancelled"],
    ["completed", "failed"],
    ["completed", "completed"],
  ] as const)("stays quiet for %s → %s", (from, to) => {
    expect(changes(from, to)).toBe(false);
  });

  it("ignores threads it hasn't seen running", () => {
    expect(
      newlyNeedingAttention(new Map(), [thread("a", "completed")]),
    ).toEqual([]);
  });
});

describe("titleWithCount", () => {
  it("adds, replaces and removes the count", () => {
    expect(titleWithCount("Flint", 1)).toBe("(1) Flint");
    expect(titleWithCount("(1) Flint", 12)).toBe("(12) Flint");
    expect(titleWithCount("(12) Flint", 0)).toBe("Flint");
  });
});
