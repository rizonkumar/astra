import { afterEach, describe, expect, it, vi } from "vitest";

import { PROVIDER_CATALOG, PROVIDER_IDS } from "@/lib/ai/model-ref";
import {
  MODEL_PRICES,
  PROVIDERS,
  estimateCostUsd,
  getDefaultModelOverride,
  getDefaultModelRef,
  getDefaultModelRefs,
  getEnvKey,
} from "@/lib/ai/providers";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("estimateCostUsd", () => {
  it("prices input and output per million tokens", () => {
    // openai:gpt-5.5 is $5 in / $30 out per 1M tokens.
    expect(
      estimateCostUsd("openai:gpt-5.5", {
        inputTokens: 1_000_000,
        outputTokens: 1_000_000,
      }),
    ).toBeCloseTo(35);
    expect(
      estimateCostUsd("openai:gpt-5.5", {
        inputTokens: 2000,
        outputTokens: 500,
      }),
    ).toBeCloseTo(0.025);
  });

  it("is free for Ollama models", () => {
    expect(
      estimateCostUsd("ollama:llama3.2", {
        inputTokens: 10_000,
        outputTokens: 10_000,
      }),
    ).toBe(0);
  });

  it("is unknown for models without a price", () => {
    expect(
      estimateCostUsd("openai:custom", { inputTokens: 1, outputTokens: 1 }),
    ).toBeUndefined();
    expect(
      estimateCostUsd("bad", { inputTokens: 1, outputTokens: 1 }),
    ).toBeUndefined();
  });

  it("is zero for zero tokens", () => {
    expect(
      estimateCostUsd("google:gemini-3.8-flash", {
        inputTokens: 0,
        outputTokens: 0,
      }),
    ).toBe(0);
  });

  it("has a price for every curated cloud model", () => {
    for (const id of PROVIDER_IDS) {
      if (id === "ollama") continue;
      for (const model of PROVIDER_CATALOG[id].models) {
        if (model.id === "openrouter/auto") continue;
        expect(
          MODEL_PRICES[`${id}:${model.id}`],
          `${id}:${model.id}`,
        ).toBeDefined();
      }
    }
  });
});

describe("default models", () => {
  it("uses the built-in defaults without overrides", () => {
    vi.stubEnv("FLINT_DEFAULT_CHAT_MODEL", "");
    vi.stubEnv("FLINT_DEFAULT_COMPLETION_MODEL", "");
    expect(getDefaultModelRefs()).toEqual({
      chat: "google:gemini-3.8-flash",
      completion: "google:gemini-3.5-flash-lite",
    });
  });

  it("uses a valid env override", () => {
    vi.stubEnv("FLINT_DEFAULT_CHAT_MODEL", " anthropic:claude-haiku-5-5 ");
    expect(getDefaultModelOverride("chat")).toBe("anthropic:claude-haiku-5-5");
    expect(getDefaultModelRef("chat")).toBe("anthropic:claude-haiku-5-5");
  });

  it("ignores an invalid env override", () => {
    vi.stubEnv("FLINT_DEFAULT_COMPLETION_MODEL", "not-a-ref");
    expect(getDefaultModelOverride("completion")).toBeUndefined();
    expect(getDefaultModelRef("completion")).toBe(
      "google:gemini-3.5-flash-lite",
    );
  });
});

describe("getEnvKey", () => {
  it("reads and trims the provider's env key", () => {
    vi.stubEnv("OPENAI_API_KEY", "  sk-test  ");
    expect(getEnvKey("openai")).toBe("sk-test");
  });

  it("treats blank keys as missing, and Ollama has none", () => {
    vi.stubEnv("OPENAI_API_KEY", "   ");
    expect(getEnvKey("openai")).toBeUndefined();
    expect(getEnvKey("ollama")).toBeUndefined();
  });

  it("shares keys in production only when the operator says so", () => {
    vi.stubEnv("OPENAI_API_KEY", "sk-test");
    vi.stubEnv("NODE_ENV", "production");
    expect(getEnvKey("openai")).toBeUndefined();
    vi.stubEnv("FLINT_SHARED_KEYS", "1");
    expect(getEnvKey("openai")).toBe("sk-test");
  });

  it("gives every cloud provider an env key name and a key check", () => {
    for (const id of PROVIDER_IDS) {
      if (id === "ollama") continue;
      expect(PROVIDERS[id].envKey).toMatch(/_API_KEY$/);
      expect(PROVIDERS[id].verifyKey?.("k").url).toMatch(/^https:\/\//);
    }
  });
});
