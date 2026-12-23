import "server-only";

import { createAnthropic } from "@ai-sdk/anthropic";
import { createDeepSeek } from "@ai-sdk/deepseek";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createGroq } from "@ai-sdk/groq";
import { createOpenAI } from "@ai-sdk/openai";
import { createXai } from "@ai-sdk/xai";
import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import {
  defaultSettingsMiddleware,
  wrapLanguageModel,
  type LanguageModelMiddleware,
  type LanguageModel,
} from "ai";
import { createOllama } from "ollama-ai-provider-v2";

import {
  FALLBACK_MODEL_REFS,
  findCatalogModel,
  PROVIDER_CATALOG,
  parseModelRef,
  type ModelPurpose,
  type ProviderId,
  type ProviderInfo,
} from "./model-ref";
import { DEFAULT_OLLAMA_BASE_URL, ollamaFetch } from "./ollama-fetch";

/**
 * Context window requested from Ollama. Its own default (4096 tokens) is
 * smaller than the agent's system prompt plus tool schemas, and Ollama drops
 * the start of an over-long prompt silently, so the model loses its
 * instructions. Every Ollama call uses the same value: a different one makes
 * Ollama reload the model. Override with OLLAMA_NUM_CTX.
 */
export const OLLAMA_NUM_CTX = (() => {
  const value = Number(process.env.OLLAMA_NUM_CTX);
  return Number.isInteger(value) && value >= 2048 ? value : 16_384;
})();

/**
 * The Ollama provider sends `maxOutputTokens` as a field Ollama's chat API
 * ignores, so a model stuck in a loop never stops. This passes it as the
 * `num_predict` option Ollama does read.
 */
const ollamaOutputCap: LanguageModelMiddleware = {
  specificationVersion: "v4",
  transformParams: async ({ params }) => {
    if (params.maxOutputTokens === undefined) return params;
    const ollama = (params.providerOptions?.ollama ?? {}) as {
      options?: Record<string, unknown>;
    };
    return {
      ...params,
      providerOptions: {
        ...params.providerOptions,
        ollama: {
          ...ollama,
          options: { ...ollama.options, num_predict: params.maxOutputTokens },
        },
      },
    };
  },
};

interface ModelFactoryOptions {
  apiKey?: string;
  baseUrl?: string;
}

interface ServerProvider extends ProviderInfo {
  /** Env var of the server's own key, see `getEnvKey` (none for Ollama). */
  envKey?: string;
  /** Cheap authenticated request used to check a key before storing it. */
  verifyKey?: (apiKey: string) => {
    url: string;
    headers: Record<string, string>;
  };
  createModel: (modelId: string, options: ModelFactoryOptions) => LanguageModel;
}

const bearer = (url: string) => (apiKey: string) => ({
  url,
  headers: { Authorization: `Bearer ${apiKey}` },
});

export const PROVIDERS: Record<ProviderId, ServerProvider> = {
  google: {
    ...PROVIDER_CATALOG.google,
    envKey: "GOOGLE_GENERATIVE_AI_API_KEY",
    verifyKey: (apiKey) => ({
      url: "https://generativelanguage.googleapis.com/v1beta/models?pageSize=1",
      headers: { "x-goog-api-key": apiKey },
    }),
    createModel: (modelId, { apiKey }) =>
      createGoogleGenerativeAI({ apiKey })(modelId),
  },
  openai: {
    ...PROVIDER_CATALOG.openai,
    envKey: "OPENAI_API_KEY",
    verifyKey: bearer("https://api.openai.com/v1/models"),
    createModel: (modelId, { apiKey }) => createOpenAI({ apiKey })(modelId),
  },
  anthropic: {
    ...PROVIDER_CATALOG.anthropic,
    envKey: "ANTHROPIC_API_KEY",
    verifyKey: (apiKey) => ({
      url: "https://api.anthropic.com/v1/models?limit=1",
      headers: { "x-api-key": apiKey, "anthropic-version": "2023-06-01" },
    }),
    createModel: (modelId, { apiKey }) => createAnthropic({ apiKey })(modelId),
  },
  xai: {
    ...PROVIDER_CATALOG.xai,
    envKey: "XAI_API_KEY",
    verifyKey: bearer("https://api.x.ai/v1/models"),
    createModel: (modelId, { apiKey }) => createXai({ apiKey })(modelId),
  },
  groq: {
    ...PROVIDER_CATALOG.groq,
    envKey: "GROQ_API_KEY",
    verifyKey: bearer("https://api.groq.com/openai/v1/models"),
    createModel: (modelId, { apiKey }) => createGroq({ apiKey })(modelId),
  },
  deepseek: {
    ...PROVIDER_CATALOG.deepseek,
    envKey: "DEEPSEEK_API_KEY",
    verifyKey: bearer("https://api.deepseek.com/models"),
    createModel: (modelId, { apiKey }) => createDeepSeek({ apiKey })(modelId),
  },
  openrouter: {
    ...PROVIDER_CATALOG.openrouter,
    envKey: "OPENROUTER_API_KEY",
    verifyKey: bearer("https://openrouter.ai/api/v1/key"),
    createModel: (modelId, { apiKey }) =>
      createOpenRouter({ apiKey, appName: "Flint" }).chat(modelId),
  },
  ollama: {
    ...PROVIDER_CATALOG.ollama,
    createModel: (modelId, { baseUrl }) =>
      wrapLanguageModel({
        model: createOllama({
          baseURL: `${baseUrl ?? DEFAULT_OLLAMA_BASE_URL}/api`,
          fetch: ollamaFetch,
        })(modelId),
        middleware: [
          defaultSettingsMiddleware({
            settings: {
              providerOptions: {
                ollama: { options: { num_ctx: OLLAMA_NUM_CTX } },
              },
            },
          }),
          ollamaOutputCap,
        ],
      }),
  },
};

/**
 * Whether people without a key of their own use the server's keys. In
 * production only when the operator says so: whoever runs the server pays for
 * what everyone who can sign in does with them.
 */
const sharesKeys = () =>
  process.env.NODE_ENV !== "production" ||
  process.env.FLINT_SHARED_KEYS === "1";

/** The server's key for a provider, if it has one and shares it. */
export const getEnvKey = (provider: ProviderId) => {
  if (!sharesKeys()) return undefined;
  const envKey = PROVIDERS[provider].envKey;
  const value = envKey ? process.env[envKey]?.trim() : undefined;
  return value || undefined;
};

const DEFAULT_MODEL_ENV: Record<ModelPurpose, string> = {
  chat: "FLINT_DEFAULT_CHAT_MODEL",
  completion: "FLINT_DEFAULT_COMPLETION_MODEL",
};

/** The deployment's FLINT_DEFAULT_*_MODEL for a purpose, when set and valid. */
export const getDefaultModelOverride = (purpose: ModelPurpose) => {
  const override = process.env[DEFAULT_MODEL_ENV[purpose]]?.trim();
  return override && parseModelRef(override) ? override : undefined;
};

/** Default model ref for a purpose: env override when valid, else the built-in default. */
export const getDefaultModelRef = (purpose: ModelPurpose) =>
  getDefaultModelOverride(purpose) ?? FALLBACK_MODEL_REFS[purpose];

export const getDefaultModelRefs = (): Record<ModelPurpose, string> => ({
  chat: getDefaultModelRef("chat"),
  completion: getDefaultModelRef("completion"),
});

export interface ModelPrice {
  /** USD per 1M input tokens. */
  input: number;
  /** USD per 1M output tokens. */
  output: number;
}

/**
 * List prices of the curated models, keyed by model ref, for cost estimates.
 * Ollama and models outside the catalog have none.
 */
export const MODEL_PRICES: Partial<Record<string, ModelPrice>> = {
  "google:gemini-3.8-flash": { input: 1.5, output: 7.5 },
  "google:gemini-3.5-flash-lite": { input: 0.1, output: 0.4 },
  "google:gemini-3.5-flash": { input: 0.3, output: 2.5 },
  "google:gemini-3.1-pro-preview": { input: 2, output: 12 },
  "openai:gpt-5.5": { input: 5, output: 30 },
  "openai:gpt-5.4": { input: 1.25, output: 10 },
  "openai:gpt-5.4-mini": { input: 0.25, output: 2 },
  "openai:gpt-5.4-nano": { input: 0.05, output: 0.4 },
  "openai:gpt-5.3-codex": { input: 1.25, output: 10 },
  "anthropic:claude-opus-5-5": { input: 4, output: 20 },
  "anthropic:claude-sonnet-5-5": { input: 3, output: 15 },
  "anthropic:claude-haiku-5-5": { input: 1, output: 5 },
  "xai:grok-4.7": { input: 3, output: 15 },
  "xai:grok-4.20-non-reasoning": { input: 0.2, output: 0.5 },
  "xai:grok-3-mini": { input: 0.3, output: 0.5 },
  "groq:openai/gpt-oss-120b": { input: 0.15, output: 0.75 },
  "deepseek:deepseek-v4-pro": { input: 0.55, output: 2.19 },
  "deepseek:deepseek-v4-flash": { input: 0.28, output: 0.42 },
  "openrouter:anthropic/claude-sonnet-5.5": { input: 3, output: 15 },
  "openrouter:openai/gpt-5.5": { input: 5, output: 30 },
  "openrouter:google/gemini-3.8-flash": { input: 1.5, output: 7.5 },
  "openrouter:deepseek/deepseek-v4-flash": { input: 0.28, output: 0.42 },
};

/** Estimated USD cost of a run; undefined when the model has no known price. Local models are free. */
export const estimateCostUsd = (
  modelRef: string,
  usage: { inputTokens: number; outputTokens: number },
) => {
  if (parseModelRef(modelRef)?.provider === "ollama") return 0;
  const price = MODEL_PRICES[modelRef];
  if (!price) return undefined;
  return (
    (usage.inputTokens * price.input + usage.outputTokens * price.output) /
    1_000_000
  );
};

/**
 * The context window a run with `modelRef` gets, in tokens: the `num_ctx`
 * Flint sends to Ollama, or the cloud model's window from the catalog.
 * Undefined when unknown.
 */
export const getContextLimit = (modelRef: string) => {
  const parsed = parseModelRef(modelRef);
  if (!parsed) return undefined;
  if (parsed.provider === "ollama") return OLLAMA_NUM_CTX;
  return findCatalogModel(parsed.provider, parsed.modelId)?.context;
};
