import { describe, expect, it } from "vitest";

import {
  describeHelperFailure,
  describeHelperReport,
  helperBatchSize,
  helperState,
  MAX_HELPER_REPORT_CHARS,
  sumUsage,
} from "./helpers";

describe("helperBatchSize", () => {
  it.each([
    [["research", "research"], 2],
    [["research", "research", "research", "research"], 3],
    [["research", "work", "research"], 1],
    [["work", "research"], 1],
    [["work", "work"], 1],
    [["research", null, "research"], 3],
    [[null], 1],
  ] as const)("%j starts %i", (kinds, size) => {
    expect(helperBatchSize([...kinds], 3)).toBe(size);
  });

  it("starts one at a time for a local model", () => {
    expect(helperBatchSize(["research", "research"], 1)).toBe(1);
  });
});

it("reads as stopped once its reply ended without it", () => {
  expect(helperState({ status: "running" }, true)).toBe("running");
  expect(helperState({ status: "running" }, false)).toBe("stopped");
  expect(helperState({ status: "failed" }, false)).toBe("failed");
});

it("has no total cost when a price is unknown", () => {
  const priced = { inputTokens: 1, outputTokens: 2, costUsd: 0.5 };
  expect(sumUsage([])).toBeUndefined();
  expect(sumUsage([priced, priced])).toEqual({
    inputTokens: 2,
    outputTokens: 4,
    costUsd: 1,
  });
  expect(
    sumUsage([priced, { inputTokens: 1, outputTokens: 1 }])?.costUsd,
  ).toBeUndefined();
});

it("keeps the report short and names the files", () => {
  const long = "x".repeat(MAX_HELPER_REPORT_CHARS + 10);
  const report = describeHelperReport("Move it", long, ["a.ts", "b.ts"]);
  expect(report.length).toBeLessThan(MAX_HELPER_REPORT_CHARS + 200);
  expect(report).toMatch(/report cut\]\n\nFiles it changed: a\.ts, b\.ts\.$/);
  expect(describeHelperFailure("Move it", "Broke.", ["a.ts"])).toMatch(
    /^Error: .*Broke\.\n\nFiles it changed: a\.ts\./,
  );
});
