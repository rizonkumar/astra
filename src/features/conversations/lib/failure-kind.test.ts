import { describe, expect, it } from "vitest";

import { describeFailureKind } from "./failure-kind";

describe("describeFailureKind", () => {
  it("sends key problems to Providers", () => {
    expect(
      describeFailureKind("Add an OpenAI key in Settings → Providers."),
    ).toMatchObject({
      kind: "missing_key",
      settings: "providers",
      settingsPage: "openai",
    });
    expect(
      describeFailureKind(
        "OpenAI rejected the API key. Update it in Settings → Providers.",
      ),
    ).toMatchObject({ kind: "bad_key", settings: "providers" });
  });

  it("sends an unreachable Ollama to Local models", () => {
    expect(
      describeFailureKind(
        "Couldn't reach Ollama. Start it by running ollama serve in a terminal.",
      ),
    ).toMatchObject({ kind: "ollama_down", settings: "local" });
  });

  it("offers another model for rate limits, unknown models and no credit", () => {
    expect(
      describeFailureKind(
        "Your OpenAI account has no credit left, or billing isn't set up. Add credit there, or switch models in Settings → Models.",
      ),
    ).toMatchObject({ kind: "no_credit", switchModel: true });
    expect(
      describeFailureKind(
        "Gemini rate limit or quota reached. Wait a moment or switch models in Settings → Models.",
      ),
    ).toMatchObject({ kind: "rate_limit", switchModel: true });
    expect(
      describeFailureKind(
        "Gemini doesn't recognize this model. Pick another one in Settings → Models.",
      ),
    ).toMatchObject({ kind: "unknown_model", switchModel: true });
  });

  it("leaves anything else as a plain failure", () => {
    expect(describeFailureKind("The model request failed. Try again.")).toEqual(
      { kind: "other", switchModel: false },
    );
  });
});
