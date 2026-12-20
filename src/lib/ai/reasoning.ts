import type { JSONValue } from "ai";

import {
  DEFAULT_REASONING_EFFORT,
  parseModelRef,
  supportsReasoning,
  type ReasoningEffort,
} from "./model-ref";

export type ReasoningProviderOptions = Record<
  string,
  Record<string, JSONValue>
>;

const ANTHROPIC_BUDGET: Record<ReasoningEffort, number> = {
  low: 2_000,
  medium: 8_000,
  high: 16_000,
  max: 32_000,
};

const GOOGLE_BUDGET: Record<ReasoningEffort, number> = {
  low: 1_024,
  medium: 4_096,
  high: 12_288,
  max: 24_576,
};

/**
 * `providerOptions` for a reasoning model at the user's effort level; undefined
 * for models without reasoning controls.
 */
export const reasoningProviderOptions = (
  modelRef: string,
  efforts: Record<string, ReasoningEffort> | undefined,
): ReasoningProviderOptions | undefined => {
  const parsed = parseModelRef(modelRef);
  if (!parsed || !supportsReasoning(modelRef)) return undefined;
  const effort = efforts?.[modelRef] ?? DEFAULT_REASONING_EFFORT;

  switch (parsed.provider) {
    case "openai":
      return {
        openai: { reasoningEffort: effort === "max" ? "high" : effort },
      };
    case "anthropic":
      return {
        anthropic: {
          thinking: { type: "enabled", budgetTokens: ANTHROPIC_BUDGET[effort] },
        },
      };
    case "google":
      return {
        google: {
          thinkingConfig: {
            thinkingBudget: GOOGLE_BUDGET[effort],
            includeThoughts: true,
          },
        },
      };
    case "ollama":
      return { ollama: { think: true } };
    default:
      return undefined;
  }
};
