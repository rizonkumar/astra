import { describe, expect, it } from "vitest";

import {
  formatAgo,
  formatClock,
  formatDuration,
  formatStamp,
  shownDuration,
  turnTiming,
} from "@/features/conversations/lib/timeline";
import type { Message } from "@/features/conversations/types";

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

// Local-time dates, so the tests hold in any time zone.
const at = (day: number, hour: number, minute = 0) =>
  new Date(2026, 2, day, hour, minute).getTime();
const time = (ts: number) =>
  new Date(ts).toLocaleTimeString(undefined, {
    hour: "numeric",
    minute: "2-digit",
  });
const monthDay = (ts: number) =>
  new Date(ts).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
const weekday = (ts: number) =>
  new Date(ts).toLocaleDateString(undefined, { weekday: "long" });

describe("formatDuration", () => {
  it.each([
    [0, "0s"],
    [-5000, "0s"],
    [999, "0s"],
    [4 * SECOND, "4s"],
    [59 * SECOND + 999, "59s"],
    [60 * SECOND, "1m 00s"],
    [65 * SECOND, "1m 05s"],
    [59 * MINUTE + 59 * SECOND, "59m 59s"],
    [HOUR, "1h 00m"],
    [HOUR + 2 * MINUTE + 30 * SECOND, "1h 02m"],
    [26 * HOUR, "26h 00m"],
  ])("%d ms → %s", (ms, expected) => {
    expect(formatDuration(ms)).toBe(expected);
  });
});

describe("formatClock", () => {
  it("shows only the time today", () => {
    const now = at(10, 18);
    expect(formatClock(at(10, 9, 5), now)).toBe(time(at(10, 9, 5)));
  });

  it("adds the date on other days", () => {
    const now = at(10, 18);
    const ts = at(9, 23, 59);
    expect(formatClock(ts, now)).toBe(`${monthDay(ts)}, ${time(ts)}`);
  });
});

describe("formatStamp", () => {
  const now = at(20, 12);

  it("shows only the time today", () => {
    expect(formatStamp(at(20, 0, 1), now)).toBe(time(at(20, 0, 1)));
  });

  it("shows the weekday within the last six days", () => {
    const ts = at(16, 9);
    expect(formatStamp(ts, now)).toBe(`${weekday(ts)} ${time(ts)}`);
  });

  it("shows the date from six days back", () => {
    const ts = now - 6 * DAY;
    expect(formatStamp(ts, now)).toBe(`${monthDay(ts)}, ${time(ts)}`);
  });
});

describe("formatAgo", () => {
  const now = at(20, 12);

  it.each([
    [0, "just now"],
    [59 * SECOND, "just now"],
    [MINUTE, "1m ago"],
    [59 * MINUTE, "59m ago"],
    [HOUR, "1h ago"],
    [23 * HOUR, "23h ago"],
    [DAY, "1d ago"],
    [29 * DAY, "29d ago"],
  ])("%d ms ago → %s", (elapsed, expected) => {
    expect(formatAgo(now - elapsed, now)).toBe(expected);
  });

  it("treats future times as just now", () => {
    expect(formatAgo(now + HOUR, now)).toBe("just now");
  });

  it("shows a date after 30 days", () => {
    const ts = now - 30 * DAY;
    expect(formatAgo(ts, now)).toBe(monthDay(ts));
  });
});

describe("turnTiming", () => {
  it("uses startedAt and completedAt when set", () => {
    const message = {
      _creationTime: 1,
      startedAt: 2,
      completedAt: 3,
    } as Message;
    expect(turnTiming(message)).toEqual({ startedAt: 2, completedAt: 3 });
  });

  it("falls back to the creation time for older replies", () => {
    const message = { _creationTime: 1 } as Message;
    expect(turnTiming(message)).toEqual({
      startedAt: 1,
      completedAt: undefined,
    });
  });
});

describe("shownDuration", () => {
  it("leaves out what is unknown or would read 0s", () => {
    expect(shownDuration(1000, undefined)).toBeNull();
    expect(shownDuration(1000, 1000)).toBeNull();
    expect(shownDuration(1000, 1999)).toBeNull();
    expect(shownDuration(1000, 2000)).toBe(1000);
  });
});
