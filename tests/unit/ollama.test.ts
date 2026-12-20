import { describe, expect, it } from "vitest";

import { parseParameterCount, pickOllamaDefaults } from "@/lib/ai/ollama";

describe("parseParameterCount", () => {
  it.each([
    ["31.3B", 31.3e9],
    ["268.10M", 2.681e8],
    ["7b", 7e9],
    ["1.5T", 1.5e12],
    ["12K", 12e3],
    ["42", 42],
    [" 3.2B ", 3.2e9],
    ["", 0],
    [undefined, 0],
    ["big", 0],
  ])("%j → %d", (size, expected) => {
    expect(parseParameterCount(size)).toBeCloseTo(expected);
  });
});

describe("pickOllamaDefaults", () => {
  const GB = 1024 ** 3;

  it("picks the largest tool model for chat and the smallest ≥2B for completion", () => {
    expect(
      pickOllamaDefaults([
        { id: "small", parameterSize: "1B", capabilities: ["completion"] },
        { id: "mid", parameterSize: "3B", capabilities: ["tools"] },
        { id: "big", parameterSize: "14B", capabilities: ["tools"] },
        { id: "huge-no-tools", parameterSize: "70B", capabilities: [] },
      ]),
    ).toEqual({ chat: "big", completion: "mid" });
  });

  it("skips models that don't fit in memory", () => {
    expect(
      pickOllamaDefaults(
        [
          {
            id: "big",
            parameterSize: "14B",
            sizeBytes: 9 * GB,
            capabilities: ["tools"],
          },
          {
            id: "mid",
            parameterSize: "8B",
            sizeBytes: 5 * GB,
            capabilities: ["tools"],
          },
        ],
        8 * GB,
      ),
    ).toEqual({ chat: "mid", completion: "mid" });
  });

  it("falls back to models with unknown capabilities, then to any tool model", () => {
    expect(pickOllamaDefaults([{ id: "old", parameterSize: "7B" }]).chat).toBe(
      "old",
    );
    expect(
      pickOllamaDefaults(
        [
          {
            id: "big",
            parameterSize: "14B",
            sizeBytes: 9 * GB,
            capabilities: ["tools"],
          },
        ],
        GB,
      ),
    ).toEqual({ chat: "big", completion: "big" });
  });

  it("uses the largest usable model for completion when none reaches 2B", () => {
    expect(
      pickOllamaDefaults([
        { id: "a", parameterSize: "1B" },
        { id: "b", parameterSize: "500M" },
      ]).completion,
    ).toBe("a");
  });

  it("returns nothing without models", () => {
    expect(pickOllamaDefaults([])).toEqual({
      chat: undefined,
      completion: undefined,
    });
  });
});
