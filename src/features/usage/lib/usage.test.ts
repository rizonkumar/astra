import { describe, expect, it } from "vitest";

import {
  budgetLevel,
  costText,
  daysBetween,
  monthStartDay,
  niceScale,
  OTHER,
  pickSeries,
  rangeStartDay,
  parseAmount,
} from "./usage";

const cell = (fields: Partial<Parameters<typeof costText>[0]> = {}) => ({
  runs: 1,
  inputTokens: 0,
  outputTokens: 0,
  costUsd: 0,
  unpricedRuns: 0,
  localRuns: 0,
  ...fields,
});

describe("ranges", () => {
  const now = Date.parse("2026-12-20T08:00:00Z");
  it("counts today as the last day of the range", () => {
    expect(rangeStartDay("7d", now)).toBe("2026-12-14");
    expect(rangeStartDay("30d", now)).toBe("2026-11-21");
    expect(rangeStartDay("all", now)).toBeUndefined();
    expect(daysBetween("2026-12-14", "2026-12-20")).toHaveLength(7);
  });
  it("starts the budget month on the 1st", () => {
    expect(monthStartDay(now)).toBe("2026-12-01");
  });
});

describe("costText", () => {
  it("says free for local runs and price unknown when nothing was priced", () => {
    expect(costText(cell({ localRuns: 1 }))).toBe("free");
    expect(costText(cell({ unpricedRuns: 1 }))).toBe("price unknown");
    expect(costText(cell({ runs: 2, unpricedRuns: 1, costUsd: 0.5 }))).toBe(
      "$0.500",
    );
    expect(costText(cell({ costUsd: 12.345 }))).toBe("$12.35");
  });
});

describe("pickSeries", () => {
  const rows = [
    { modelId: "openai:gpt-5.4", ...cell({ costUsd: 5 }) },
    { modelId: "openai:gpt-5.5", ...cell({ costUsd: 1 }) },
    { modelId: "anthropic:claude-sonnet-5-5", ...cell({ costUsd: 3 }) },
    { modelId: "google:gemini-3.5-flash", ...cell({ costUsd: 2 }) },
    { modelId: "deepseek:deepseek-v4-flash", ...cell({ costUsd: 0.5 }) },
    { modelId: "xai:grok-4.7", ...cell({ costUsd: 0.2 }) },
    { modelId: "ollama:llama3.2", ...cell({ localRuns: 1 }) },
  ];

  it("groups by provider, biggest first, and leaves zero series out", () => {
    const { series, keyOf } = pickSeries(rows.slice(0, 4), "cost", "provider");
    expect(series.map((s) => s.key)).toEqual(["openai", "anthropic", "google"]);
    expect(keyOf("openai:gpt-5.5")).toBe("openai");
  });

  it("folds everything past the cap into Other", () => {
    const { series, keyOf } = pickSeries(rows, "cost", "model");
    expect(series.map((s) => s.key)).toEqual([
      "openai:gpt-5.4",
      "anthropic:claude-sonnet-5-5",
      "google:gemini-3.5-flash",
      OTHER,
    ]);
    expect(keyOf("xai:grok-4.7")).toBe(OTHER);
  });

  it("counts local runs when stacking tokens", () => {
    const local = [
      { modelId: "ollama:llama3.2", ...cell({ inputTokens: 10 }) },
    ];
    expect(pickSeries(local, "tokens", "provider").series).toEqual([
      { key: "ollama", label: "Ollama" },
    ]);
  });
});

describe("niceScale", () => {
  it("rounds the axis up to clean steps", () => {
    expect(niceScale(1.7)).toEqual({ max: 2, ticks: [0, 1, 2] });
    expect(niceScale(0)).toEqual({ max: 1, ticks: [0] });
    expect(niceScale(9_400).max).toBe(10_000);
  });
});

describe("budgetLevel", () => {
  it("warns at 80% and 100%", () => {
    expect(budgetLevel(7.9, 10)).toBeNull();
    expect(budgetLevel(8, 10)).toBe("near");
    expect(budgetLevel(10, 10)).toBe("over");
    expect(budgetLevel(100, null)).toBeNull();
  });
});

describe("parseAmount", () => {
  it("reads thousands and either decimal mark, and nothing else", () => {
    expect(
      ["20", "$1,250.50", "1,000", "12,50", "0.5"].map(parseAmount),
    ).toEqual([20, 1250.5, 1000, 12.5, 0.5]);
    for (const text of ["", "1e3", "0x10", "1.000,50", "-5", "1,2345"]) {
      expect(parseAmount(text), text).toBeNaN();
    }
  });
});
