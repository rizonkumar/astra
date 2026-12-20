import "server-only";

import { createAnthropic } from "@ai-sdk/anthropic";
import { createDeepSeek } from "@ai-sdk/deepseek";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createGroq } from "@ai-sdk/groq";
import { createOpenAI } from "@ai-sdk/openai";
import { createXai } from "@ai-sdk/xai";
import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import type { LanguageModel } from "ai";
import { createOllama } from "ollama-ai-provider-v2";

import {
  FALLBACK_MODEL_REFS,
  PROVIDER_CATALOG,
  parseModelRef,
  type ModelPurpose,
  type ProviderId,
  type ProviderInfo,
} from "./model-ref";

export const DEFAULT_OLLAMA_BASE_URL = "http://localhost:11434";

/**
 * Fetch for every Ollama request. Refuses redirects so a vetted public URL
 * can't bounce the server to a private address.
 */
export const ollamaFetch: typeof fetch = (input, init) =>
  fetch(input, { ...init, redirect: "error" });

interface ModelFactoryOptions {
  apiKey?: string;
  baseUrl?: string;
}

interface ServerProvider extends ProviderInfo {
  /** Server-wide fallback key env var (none for Ollama). */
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
      createOllama({
        baseURL: `${baseUrl ?? DEFAULT_OLLAMA_BASE_URL}/api`,
        fetch: ollamaFetch,
      })(modelId),
  },
};

/** Server-wide key for a provider, if the deployment configured one. */
export const getEnvKey = (provider: ProviderId) => {
  const envKey = PROVIDERS[provider].envKey;
  const value = envKey ? process.env[envKey]?.trim() : undefined;
  return value || undefined;
};

const DEFAULT_MODEL_ENV: Record<ModelPurpose, string> = {
  chat: "FLINT_DEFAULT_CHAT_MODEL",
  completion: "FLINT_DEFAULT_COMPLETION_MODEL",
};

/** Default model ref for a purpose: env override when valid, else the built-in default. */
export const getDefaultModelRef = (purpose: ModelPurpose) => {
  const override = process.env[DEFAULT_MODEL_ENV[purpose]]?.trim();
  return override && parseModelRef(override)
    ? override
    : FALLBACK_MODEL_REFS[purpose];
};

export const getDefaultModelRefs = (): Record<ModelPurpose, string> => ({
  chat: getDefaultModelRef("chat"),
  completion: getDefaultModelRef("completion"),
});
