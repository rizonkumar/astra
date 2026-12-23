import { describe, expect, it } from "vitest";

import { describeRunUsage, totalUsage } from "./usage";

const modelSwitch = {
  from: "openai:gpt-5.4",
  to: "deepseek:deepseek-v4-pro",
  reason: "no_credit" as const,
  usage: { inputTokens: 1000, outputTokens: 100, costUsd: 0.5 },
};
const usage = { inputTokens: 10, outputTokens: 1, costUsd: 0.25 };

describe("the usage of a run", () => {
  it("adds up both models after a switch", () => {
    expect(totalUsage({ modelSwitch, usage })).toEqual({
      inputTokens: 1010,
      outputTokens: 101,
      costUsd: 0.75,
    });
    expect(totalUsage({ usage })).toEqual(usage);
    expect(totalUsage({})).toBeUndefined();
  });

  it("shows no cost when one price is unknown", () => {
    const unpriced = { inputTokens: 10, outputTokens: 1 };
    expect(totalUsage({ modelSwitch, usage: unpriced })?.costUsd).toBe(
      undefined,
    );
  });

  it("counts what helpers used", () => {
    const helper = { usage: [{ modelId: "a:b", ...usage }] };
    const helpers = [helper, helper] as never;
    expect(totalUsage({ usage, helpers })).toEqual({
      inputTokens: 30,
      outputTokens: 3,
      costUsd: 0.75,
    });
    expect(describeRunUsage({ usage, helpers })).toMatch(
      /^Agent: 10 input .*\nHelpers: 20 input/,
    );
  });

  it("says which model used what", () => {
    expect(describeRunUsage({ modelSwitch, usage })).toMatch(
      /^GPT-5\.4: 1,000 input .*\nDeepSeek V4 Pro: 10 input/,
    );
  });
});
