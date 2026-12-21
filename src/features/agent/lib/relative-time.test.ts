import { afterEach, describe, expect, it, vi } from "vitest";

import { shortRelativeTime, timeBucket } from "./relative-time";

describe("shortRelativeTime", () => {
  it("compacts elapsed time", () => {
    const now = 1_000_000_000_000;
    expect(shortRelativeTime(now - 10_000, now)).toBe("now");
    expect(shortRelativeTime(now - 5 * 60_000, now)).toBe("5m");
    expect(shortRelativeTime(now - 3 * 3_600_000, now)).toBe("3h");
    expect(shortRelativeTime(now - 2 * 86_400_000, now)).toBe("2d");
  });
});

describe("timeBucket", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("buckets by local calendar day", () => {
    const now = new Date(2026, 5, 10, 15, 0).getTime();
    expect(timeBucket(new Date(2026, 5, 10, 0, 30).getTime(), now)).toBe(
      "recent",
    );
    expect(timeBucket(new Date(2026, 5, 9, 23, 30).getTime(), now)).toBe(
      "yesterday",
    );
    expect(timeBucket(new Date(2026, 5, 9, 0, 0).getTime(), now)).toBe(
      "yesterday",
    );
    expect(timeBucket(new Date(2026, 5, 8, 23, 59).getTime(), now)).toBe(
      "earlier",
    );
  });

  it("keeps yesterday's start in yesterday across a DST change", () => {
    // Run under TZ=America/New_York in CI-less envs this crosses 2026-03-08
    // (a 23-hour day); elsewhere it still holds, as it is calendar based.
    const now = new Date(2026, 2, 9, 12, 0).getTime();
    expect(timeBucket(new Date(2026, 2, 8, 0, 30).getTime(), now)).toBe(
      "yesterday",
    );
    expect(timeBucket(new Date(2026, 2, 7, 23, 30).getTime(), now)).toBe(
      "earlier",
    );
  });
});
