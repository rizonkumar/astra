import "server-only";

import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createOpenAI } from "@ai-sdk/openai";
import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import { embedMany, type EmbeddingModel } from "ai";
import { createOllama } from "ollama-ai-provider-v2";

import {
  AiConfigError,
  discoverOllama,
  getEnvKey,
  loadServerAiSettings,
  parseModelRef,
  PROVIDER_CATALOG,
  resolveOllamaBaseUrl,
  type ServerAiSettings,
} from "@/lib/ai";
import { ollamaFetch } from "@/lib/ai/ollama-fetch";
import { getUserKey } from "@/lib/ai/resolve-model";
import {
  embeddingCostUsd,
  embeddingModelLabel,
  EMBEDDING_MODELS,
  findEmbeddingModel,
  type EmbeddingModelInfo,
} from "@/lib/code-index/models";
import { UNRELATED_QUESTIONS } from "@/lib/code-index/closeness";
import { estimateTokens } from "@/lib/code-index/pieces";

/** Texts sent in one request; every provider takes at least this many. */
const BATCH = 50;
const TIMEOUT_MS = 60_000;
/** A local model can be slow, and has to load first. */
const LOCAL_TIMEOUT_MS = 180_000;

export interface Embedder {
  info: EmbeddingModelInfo;
  model: EmbeddingModel;
}

/**
 * The embedding model with `userId`'s own key, or the server's when it shares
 * one. Throws an `AiConfigError` that says what to do when there is neither.
 */
export const resolveEmbedder = async (
  userId: string,
  modelRef: string,
): Promise<Embedder> => {
  const info = findEmbeddingModel(modelRef);
  const parsed = parseModelRef(modelRef);
  if (!info || !parsed) {
    throw new AiConfigError(
      "Flint can't search with this model any more. Pick another model.",
    );
  }
  const settings = await loadServerAiSettings(userId);
  const { provider, modelId } = parsed;
  if (provider === "ollama") {
    const { baseUrl, allowed } = await resolveOllamaBaseUrl(
      settings?.ollamaBaseUrl,
    );
    if (!allowed) {
      throw new AiConfigError(
        "This Ollama URL isn't allowed on a hosted server. Use a public URL in Settings → Local models.",
        provider,
      );
    }
    const ollama = createOllama({
      baseURL: `${baseUrl}/api`,
      fetch: ollamaFetch,
    });
    return {
      info,
      model: ollama.embedding(modelId, {
        maxEmbeddingsPerCall: BATCH,
        ...(info.sized && { dimensions: info.dimensions }),
      }),
    };
  }

  const apiKey = getUserKey(settings, provider) ?? getEnvKey(provider);
  if (!apiKey) {
    const { label } = PROVIDER_CATALOG[provider];
    throw new AiConfigError(
      `Search by meaning uses ${embeddingModelLabel(modelRef)} here. Add ${/^[aeiou]/i.test(label) ? "an" : "a"} ${label} key in Settings → Providers.`,
      provider,
    );
  }
  switch (provider) {
    case "google":
      return {
        info,
        model: createGoogleGenerativeAI({ apiKey }).embedding(modelId),
      };
    case "openai":
      return { info, model: createOpenAI({ apiKey }).embedding(modelId) };
    default:
      return {
        info,
        model: createOpenRouter({
          apiKey,
          appName: "Flint",
        }).textEmbeddingModel(modelId, {
          extraBody: { dimensions: info.dimensions },
        }),
      };
  }
};

const round = (value: number) => Number(value.toFixed(6));

/** A vector for each text, and what they cost. */
const embedTexts = async (
  { info, model }: Embedder,
  texts: string[],
  { signal, maxRetries = 2 }: { signal?: AbortSignal; maxRetries?: number },
) => {
  const embeddings: number[][] = [];
  let reported = 0;
  for (let start = 0; start < texts.length; start += BATCH) {
    const timeout = AbortSignal.timeout(
      info.provider === "ollama" ? LOCAL_TIMEOUT_MS : TIMEOUT_MS,
    );
    const result = await embedMany({
      model,
      values: texts.slice(start, start + BATCH),
      maxRetries,
      abortSignal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      providerOptions: {
        ...(info.provider === "google" && {
          google: { outputDimensionality: info.dimensions },
        }),
        ...(info.provider === "openai" && {
          openai: { dimensions: info.dimensions },
        }),
      },
    });
    for (const embedding of result.embeddings) {
      if (embedding.length !== info.dimensions) {
        throw new AiConfigError(
          `${embeddingModelLabel(info.ref)} answered in a size Flint can't use. Pick another model.`,
          info.provider,
        );
      }
      // Six digits are plenty, and half as much to send and keep.
      embeddings.push(embedding.map(round));
    }
    reported += result.usage?.tokens || 0;
  }
  // Google doesn't say how many tokens it counted.
  const tokens =
    reported ||
    estimateTokens(texts.reduce((sum, text) => sum + text.length, 0));
  return {
    embeddings,
    usage: { tokens, costUsd: embeddingCostUsd(info.ref, tokens) },
  };
};

export const embedPieces = (
  embedder: Embedder,
  pieces: { path: string; text: string }[],
) =>
  embedTexts(
    embedder,
    pieces.map(({ path, text }) => embedder.info.piece(path, text)),
    {},
  );

export const embedQuestion = async (
  embedder: Embedder,
  question: string,
  signal?: AbortSignal,
) => {
  const { embeddings, usage } = await embedTexts(
    embedder,
    [embedder.info.question(question)],
    { signal, maxRetries: 1 },
  );
  return { embedding: embeddings[0], usage };
};

/** The unrelated questions' vectors, by model: they never change. */
const unrelatedVectors = new Map<string, number[][]>();

/**
 * A question's vector for a search, with those of the questions its results
 * are measured against. They go along in the same request, once per model
 * until the server restarts.
 */
export const embedSearch = async (
  embedder: Embedder,
  question: string,
  signal?: AbortSignal,
) => {
  const { info } = embedder;
  const known = unrelatedVectors.get(info.ref);
  const { embeddings, usage } = await embedTexts(
    embedder,
    [question, ...(known ? [] : UNRELATED_QUESTIONS)].map(info.question),
    { signal, maxRetries: 1 },
  );
  const [embedding, ...others] = embeddings;
  const unrelated = known ?? others;
  unrelatedVectors.set(info.ref, unrelated);
  return { embedding, unrelated, usage };
};

export interface ModelChoice {
  ref: string;
  /** Why it can't be used yet, if so. */
  missing: "key" | "install" | "ollama" | null;
}

const hasKey = (settings: ServerAiSettings, provider: string) =>
  settings?.providerKeys.some((key) => key.provider === provider) ?? false;

/** Every model that can index a project, and whether the user can use it. */
export const listModelChoices = async (
  userId: string,
): Promise<ModelChoice[]> => {
  const settings = await loadServerAiSettings(userId);
  const ollama = await discoverOllama(settings?.ollamaBaseUrl);
  return EMBEDDING_MODELS.map(({ ref, provider }) => {
    if (provider !== "ollama") {
      const usable =
        hasKey(settings, provider) || getEnvKey(provider) !== undefined;
      return { ref, missing: usable ? null : "key" };
    }
    if (ollama.status !== "running") return { ref, missing: "ollama" };
    const name = ref.slice("ollama:".length);
    const installed = ollama.models.find(
      ({ id }) => id === name || id.startsWith(`${name}:`),
    );
    return installed
      ? {
          // The tag matters: sizes of one model don't share vectors.
          ref: `ollama:${installed.id.replace(/:latest$/, "")}`,
          missing: null,
        }
      : { ref, missing: "install" };
  });
};
