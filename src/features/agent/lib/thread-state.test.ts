import { describe, expect, it, vi } from "vitest";

vi.mock("convex/react", () => ({ useQuery: vi.fn() }));

const { fallbackThreadState, settleOption, useSeenThreads, withSeen } =
  await import("./thread-state");

describe("settleOption", () => {
  it("offers unsettle for a settled thread, settle for a settleable one", () => {
    expect(settleOption({ settled: true, settleable: false })).toBe("unsettle");
    expect(settleOption({ settled: false, settleable: true })).toBe("settle");
    expect(settleOption({})).toBeUndefined();
    expect(settleOption(undefined)).toBeUndefined();
  });
});

describe("fallbackThreadState", () => {
  it("is working only while processing", () => {
    expect(fallbackThreadState("processing")).toBe("working");
    expect(fallbackThreadState("completed")).toBe("done");
    expect(fallbackThreadState(null)).toBe("done");
  });
});

describe("withSeen", () => {
  it("returns null when nothing is newer", () => {
    expect(withSeen({ a: 5 }, { a: 5, b: 0 })).toBeNull();
  });

  it("merges newer marks and keeps the existing ones", () => {
    expect(withSeen({ a: 5 }, { a: 9, b: 2 })).toEqual({ a: 9, b: 2 });
  });
});

describe("markUnread", () => {
  it("makes the thread's last change new again, until it is seen", () => {
    useSeenThreads.setState({ since: 0, seen: { a: 5, b: 7 } });
    useSeenThreads.getState().markUnread("a", 5);
    expect(useSeenThreads.getState().seen).toEqual({ a: 4, b: 7 });
    useSeenThreads.getState().markSeen("a", 5);
    expect(useSeenThreads.getState().seen).toEqual({ a: 5, b: 7 });
  });
});
