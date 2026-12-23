import { describe, expect, it } from "vitest";

import type { AvailableModelsResponse } from "@/lib/ai/model-ref";

import { describeHelperModel } from "./describe-helper-model";

const available = {
  models: [
    { ref: "google:gemini-3.8-flash", available: true },
    { ref: "ollama:phi3", available: true, tools: false },
    { ref: "ollama:tiny", available: true, tools: true, small: true },
    { ref: "xai:grok-4.7", available: false, reason: "Add a Grok key" },
  ],
} as unknown as AvailableModelsResponse;

describe("describeHelperModel", () => {
  it("is quiet about a model that works, or none", () => {
    expect(describeHelperModel(null, available)).toBeNull();
    expect(describeHelperModel("xai:grok-4.7", null)).toBeNull();
    expect(
      describeHelperModel("google:gemini-3.8-flash", available),
    ).toBeNull();
  });

  it.each([
    ["ollama:phi3", /can't use tools/],
    ["ollama:tiny", /too small/],
    ["xai:grok-4.7", /^Add a Grok key\. Until then/],
    ["groq:gone", /isn't available right now\. Until then/],
  ])("says why %s isn't used", (ref, expected) => {
    expect(describeHelperModel(ref, available)).toMatch(expected);
  });
});
