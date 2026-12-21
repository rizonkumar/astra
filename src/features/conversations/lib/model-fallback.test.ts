import { describe, expect, it } from "vitest";

import type { AvailableModelsResponse } from "@/lib/ai/model-ref";

import { pickToolModel, pickVisionModel } from "./model-fallback";

const response = (
  models: Partial<AvailableModelsResponse["models"][number]>[],
  chat = "a:default",
) =>
  ({
    models,
    defaults: { chat },
  }) as unknown as AvailableModelsResponse;

describe("pickVisionModel", () => {
  it("prefers the default chat model when it sees images", () => {
    const models = response([
      { ref: "a:other", available: true, vision: true },
      { ref: "a:default", available: true, vision: true },
    ]);
    expect(pickVisionModel(models)).toBe("a:default");
  });

  it("falls back to the first available vision model", () => {
    const models = response([
      { ref: "a:default", available: true, vision: false },
      { ref: "a:off", available: false, vision: true },
      { ref: "a:other", available: true, vision: true },
    ]);
    expect(pickVisionModel(models)).toBe("a:other");
  });

  it("is null without models or a match", () => {
    expect(pickVisionModel(null)).toBeNull();
    expect(
      pickVisionModel(response([{ ref: "a:x", available: true }])),
    ).toBeNull();
  });
});

describe("pickToolModel", () => {
  it("skips models that can't call tools", () => {
    const models = response([
      { ref: "a:default", available: true, tools: false },
      { ref: "a:other", available: true },
    ]);
    expect(pickToolModel(models)).toBe("a:other");
  });
});
