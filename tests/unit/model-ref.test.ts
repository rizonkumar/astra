import { describe, expect, it } from "vitest";

import {
  FALLBACK_MODEL_REFS,
  PROVIDER_CATALOG,
  PROVIDER_IDS,
  PROVIDER_LIST,
  formatModelRef,
  getModelLabel,
  isOllamaVisionModel,
  isProviderId,
  keyHint,
  parseModelRef,
  supportsReasoning,
  supportsVision,
} from "@/lib/ai/model-ref";

describe("parseModelRef", () => {
  it("splits provider and model", () => {
    expect(parseModelRef("google:gemini-3.8-flash")).toEqual({
      provider: "google",
      modelId: "gemini-3.8-flash",
    });
  });

  it("splits on the first ':' only (Ollama tags)", () => {
    expect(parseModelRef("ollama:llama3.2:3b")).toEqual({
      provider: "ollama",
      modelId: "llama3.2:3b",
    });
  });

  it("keeps slashes in OpenRouter ids", () => {
    expect(parseModelRef("openrouter:openai/gpt-5.5")?.modelId).toBe(
      "openai/gpt-5.5",
    );
  });

  it.each([
    "",
    "gemini",
    ":gemini",
    "google:",
    "google:   ",
    "nope:model",
    "Google:gemini",
  ])("rejects %j", (ref) => {
    expect(parseModelRef(ref)).toBeNull();
  });

  it("round-trips with formatModelRef", () => {
    expect(parseModelRef(formatModelRef("ollama", "qwen3:8b"))).toEqual({
      provider: "ollama",
      modelId: "qwen3:8b",
    });
  });
});

describe("catalog", () => {
  it("lists every provider once, in order", () => {
    expect(PROVIDER_LIST.map((p) => p.id)).toEqual([...PROVIDER_IDS]);
    for (const id of PROVIDER_IDS) expect(PROVIDER_CATALOG[id].id).toBe(id);
  });

  it("has unique model ids per provider", () => {
    for (const provider of PROVIDER_LIST) {
      const ids = provider.models.map((m) => m.id);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });

  it("has fallback defaults that are curated models", () => {
    for (const ref of Object.values(FALLBACK_MODEL_REFS)) {
      const parsed = parseModelRef(ref);
      expect(parsed).not.toBeNull();
      expect(
        PROVIDER_CATALOG[parsed!.provider].models.some(
          (m) => m.id === parsed!.modelId,
        ),
      ).toBe(true);
    }
  });

  it("knows provider ids", () => {
    expect(isProviderId("ollama")).toBe(true);
    expect(isProviderId("bedrock")).toBe(false);
  });
});

describe("getModelLabel", () => {
  it("uses the catalog label, else the model id, else the raw ref", () => {
    expect(getModelLabel("anthropic:claude-opus-5-5")).toBe("Claude Opus 5.5");
    expect(getModelLabel("ollama:llama3.2")).toBe("llama3.2");
    expect(getModelLabel("garbage")).toBe("garbage");
  });
});

describe("supportsReasoning", () => {
  it("reads the catalog flag for cloud models", () => {
    expect(supportsReasoning("openai:gpt-5.5")).toBe(true);
    expect(supportsReasoning("xai:grok-4.7")).toBe(false);
    expect(supportsReasoning("openai:not-in-catalog")).toBe(false);
  });

  it("guesses from the name for Ollama models", () => {
    expect(supportsReasoning("ollama:qwen3:8b")).toBe(true);
    expect(supportsReasoning("ollama:deepseek-r1:7b")).toBe(true);
    expect(supportsReasoning("ollama:llama3.2")).toBe(false);
  });

  it("is false for malformed refs", () => {
    expect(supportsReasoning("bad")).toBe(false);
  });
});

describe("supportsVision", () => {
  it("reads the catalog flag, assuming yes outside it", () => {
    expect(supportsVision("xai:grok-3-mini")).toBe(false);
    expect(supportsVision("google:gemini-3.8-flash")).toBe(true);
    expect(supportsVision("openai:custom-deployment")).toBe(true);
    expect(supportsVision("bad")).toBe(false);
  });

  it("guesses from the name for Ollama models", () => {
    expect(supportsVision("ollama:llava:7b")).toBe(true);
    expect(supportsVision("ollama:llama3.2")).toBe(false);
    expect(isOllamaVisionModel("gemma3:4b")).toBe(true);
    expect(isOllamaVisionModel("gemma3:1b")).toBe(false);
    expect(isOllamaVisionModel("gemma3:270m")).toBe(false);
    expect(isOllamaVisionModel("qwen2.5vl:7b")).toBe(true);
  });
});

describe("keyHint", () => {
  it("shows the last four characters", () => {
    expect(keyHint("sk-abcdef1234")).toBe("1234");
    expect(keyHint("ab")).toBe("ab");
  });
});
