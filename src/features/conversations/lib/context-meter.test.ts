import { describe, expect, it } from "vitest";

import {
  contextLevel,
  contextPercent,
  formatTokens,
  meterFor,
} from "./context-meter";

describe("contextPercent", () => {
  it("rounds and clamps", () => {
    expect(contextPercent(12_400, 32_768)).toBe(38);
    expect(contextPercent(10, 1_000_000)).toBe(1);
    expect(contextPercent(40_000, 32_000)).toBe(100);
    expect(contextPercent(0, 32_000)).toBe(0);
    expect(contextPercent(100, 0)).toBe(0);
  });

  it("levels at 80 and 95", () => {
    expect(contextLevel(79)).toBe("ok");
    expect(contextLevel(80)).toBe("high");
    expect(contextLevel(95)).toBe("full");
  });
});

describe("formatTokens", () => {
  it("formats like 12.4k of 32k", () => {
    expect(formatTokens(950)).toBe("950");
    expect(formatTokens(12_400)).toBe("12.4k");
    expect(formatTokens(32_000)).toBe("32k");
    expect(formatTokens(131_072)).toBe("131k");
    expect(formatTokens(1_000_000)).toBe("1M");
    expect(formatTokens(1_048_576)).toBe("1.05M");
  });
});

describe("meterFor", () => {
  const windows: Record<string, number> = {
    "google:big": 1_000_000,
    "ollama:qwen3": 16_384,
  };
  const windowOf = (ref: string) => windows[ref];
  const usage = { used: 8_000, limit: 16_384, modelId: "ollama:llama3.2" };

  it("uses the thread's window for the same model", () => {
    expect(meterFor(usage, "ollama:llama3.2", windowOf)).toEqual({
      used: 8_000,
      limit: 16_384,
      basis: "thread",
    });
    // Another local model: same num_ctx, but named as the new model's.
    expect(meterFor(usage, "ollama:qwen3", windowOf).basis).toBe("current");
  });

  it("measures against a switched model's known window", () => {
    expect(meterFor(usage, "google:big", windowOf)).toEqual({
      used: 8_000,
      limit: 1_000_000,
      basis: "current",
    });
  });

  it("says the window is the last reply's when the new one is unknown", () => {
    expect(meterFor(usage, "openrouter:mystery", windowOf)).toEqual({
      used: 8_000,
      limit: 16_384,
      basis: "lastReply",
    });
  });
});
