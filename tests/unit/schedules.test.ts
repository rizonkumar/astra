import { describe, expect, it } from "vitest";

import { isTimeZone, nextRunAfter } from "../../convex/lib/schedules";

const at = (iso: string) => Date.parse(iso);
const next = (
  every: "day" | "weekdays" | "week",
  after: string,
  timeZone = "UTC",
  weekday = 1,
  minute = 9 * 60,
) =>
  new Date(
    nextRunAfter({ every, weekday, minute, timeZone }, at(after)),
  ).toISOString();

describe("nextRunAfter", () => {
  it("picks the next time that is due", () => {
    // 2026-12-22 is a Tuesday.
    expect(next("day", "2026-12-22T08:00:00Z")).toBe(
      "2026-12-22T09:00:00.000Z",
    );
    expect(next("day", "2026-12-22T09:00:00Z")).toBe(
      "2026-12-23T09:00:00.000Z",
    );
    expect(next("weekdays", "2026-12-25T10:00:00Z")).toBe(
      "2026-12-28T09:00:00.000Z",
    );
    expect(next("week", "2026-12-22T08:00:00Z")).toBe(
      "2026-12-28T09:00:00.000Z",
    );
    expect(next("week", "2026-12-28T09:00:00Z")).toBe(
      "2027-01-04T09:00:00.000Z",
    );
  });

  it("uses the day and time of the time zone", () => {
    // Already Tuesday evening in Auckland, still Monday night in Los Angeles.
    expect(next("day", "2026-12-22T05:00:00Z", "Asia/Dhaka")).toBe(
      "2026-12-23T03:00:00.000Z",
    );
    expect(
      next("week", "2026-12-22T05:00:00Z", "America/Los_Angeles", 1, 23 * 60),
    ).toBe("2026-12-22T07:00:00.000Z");
  });

  it("keeps the time across clock changes", () => {
    // New York moves its clocks forward on 2026-03-08 and back on 2026-11-01.
    expect(next("day", "2026-03-07T15:00:00Z", "America/New_York")).toBe(
      "2026-03-08T13:00:00.000Z",
    );
    expect(next("day", "2026-10-31T14:00:00Z", "America/New_York")).toBe(
      "2026-11-01T14:00:00.000Z",
    );
    // 02:30 doesn't exist that night; it runs once, close to it.
    const skipped = nextRunAfter(
      {
        every: "day",
        weekday: 0,
        minute: 150,
        timeZone: "America/New_York",
      },
      at("2026-03-08T05:00:00Z"),
    );
    expect(Math.abs(skipped - at("2026-03-08T07:00:00Z"))).toBeLessThanOrEqual(
      60 * 60_000,
    );
  });
});

it("knows time zones", () => {
  expect(isTimeZone("Asia/Dhaka")).toBe(true);
  expect(isTimeZone("Mars/Base")).toBe(false);
});
