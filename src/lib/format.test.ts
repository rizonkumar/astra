import { describe, expect, it } from "vitest";

import {
  formatAgo,
  formatBytes,
  formatCost,
  formatCount,
  formatTokens,
  plural,
} from "./format";

const KB = 1024;
const MB = 1024 * KB;

describe("counts", () => {
  it("groups thousands the same way everywhere", () => {
    expect(formatCount(950)).toBe("950");
    expect(formatCount(1_234_567)).toBe("1,234,567");
  });

  it("puts the word in the right form", () => {
    expect(plural(0, "file")).toBe("0 files");
    expect(plural(1, "file")).toBe("1 file");
    expect(plural(1_200, "file")).toBe("1,200 files");
    expect(plural(2, "match", "matches")).toBe("2 matches");
  });
});

it.each([
  [0, "0 B"],
  [830, "830 B"],
  [1.5 * KB, "2 KB"],
  [120 * KB, "120 KB"],
  [MB - 1, "1 MB"],
  [1.44 * MB, "1.4 MB"],
  [500 * MB, "500 MB"],
  [1536 * MB, "1.5 GB"],
])("%d bytes is %s", (bytes, text) => {
  expect(formatBytes(bytes)).toBe(text);
});

it.each([
  [0, "0"],
  [950, "950"],
  [12_400, "12.4K"],
  [32_000, "32K"],
  [131_072, "131K"],
  [1_000_000, "1M"],
  [1_048_576, "1.05M"],
])("%d tokens is %s", (tokens, text) => {
  expect(formatTokens(tokens)).toBe(text);
});

it.each([
  [0, "$0"],
  [0.0001, "<$0.001"],
  [0.0312, "$0.031"],
  [1.236, "$1.24"],
  [1_250.5, "$1,250.50"],
])("%d dollars is %s", (usd, text) => {
  expect(formatCost(usd)).toBe(text);
});

it("says how long ago, and how long until", () => {
  const now = Date.UTC(2026, 2, 4, 12);
  const minutes = (count: number) => now + count * 60_000;
  expect(formatAgo(minutes(-0.5), now)).toBe("just now");
  // A clock that runs a little ahead.
  expect(formatAgo(minutes(0.5), now)).toBe("just now");
  expect(formatAgo(minutes(-1), now)).toBe("1 minute ago");
  expect(formatAgo(minutes(-5), now)).toBe("5 minutes ago");
  expect(formatAgo(minutes(48 * 60), now)).toBe("in 2 days");
});
