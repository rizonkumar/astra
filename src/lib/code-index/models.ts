/**
 * The models that can index a project for search by meaning. Vectors of two
 * models can't be compared, so an index belongs to one model and switching
 * builds a new one.
 */
import {
  isProviderId,
  parseModelRef,
  PROVIDER_CATALOG,
  type ProviderId,
} from "../ai/model-ref";
import { estimateTokens } from "./pieces";

/** Vector sizes with an index of their own in `convex/schema.ts` (`codeVectors`). */
export type VectorSize = 768 | 1024;

export interface EmbeddingModelInfo {
  /** "<provider>:<model>". For Ollama the name without a tag. */
  ref: string;
  provider: ProviderId;
  label: string;
  dimensions: VectorSize;
  /** The size is a choice the request has to name. */
  sized: boolean;
  /** USD per 1M tokens; 0 for local models. */
  price: number;
  /** One line about it for the picker. */
  note: string;
  /** What the model expects around a question and around a piece of code. */
  question: (text: string) => string;
  piece: (path: string, text: string) => string;
}

const titled = (path: string, text: string) => `title: ${path} | text: ${text}`;
const plainPiece = (path: string, text: string) => `${path}\n${text}`;
const plain = (text: string) => text;

const GEMINI = {
  dimensions: 768,
  sized: true,
  price: 0.2,
  question: (text: string) => `task: code retrieval | query: ${text}`,
  piece: titled,
} as const;

const OPENAI_SMALL = {
  dimensions: 768,
  sized: true,
  price: 0.02,
  question: plain,
  piece: plainPiece,
} as const;

/** Prices from the providers' price lists, December 2026. */
export const EMBEDDING_MODELS: readonly EmbeddingModelInfo[] = [
  {
    ref: "google:gemini-embedding-2",
    provider: "google",
    label: "Gemini Embedding 2",
    note: "Good with code. Google has a free tier.",
    ...GEMINI,
  },
  {
    ref: "openai:text-embedding-3-small",
    provider: "openai",
    label: "Text Embedding 3 Small",
    note: "Cheap and fast.",
    ...OPENAI_SMALL,
  },
  {
    ref: "openai:text-embedding-3-large",
    provider: "openai",
    label: "Text Embedding 3 Large",
    note: "Finds more than Small, for a higher price.",
    ...OPENAI_SMALL,
    price: 0.13,
  },
  {
    ref: "openrouter:openai/text-embedding-3-small",
    provider: "openrouter",
    label: "Text Embedding 3 Small",
    note: "OpenAI's model, through OpenRouter.",
    ...OPENAI_SMALL,
  },
  {
    ref: "openrouter:google/gemini-embedding-2",
    provider: "openrouter",
    label: "Gemini Embedding 2",
    note: "Google's model, through OpenRouter.",
    ...GEMINI,
  },
  {
    ref: "ollama:embeddinggemma",
    provider: "ollama",
    label: "EmbeddingGemma",
    note: "Runs on your Ollama. Small and quick.",
    dimensions: 768,
    sized: false,
    price: 0,
    question: (text) => `task: code retrieval | query: ${text}`,
    piece: titled,
  },
  {
    ref: "ollama:qwen3-embedding",
    provider: "ollama",
    label: "Qwen3 Embedding",
    note: "Runs on your Ollama. Better with code, but slower.",
    dimensions: 1024,
    sized: true,
    price: 0,
    question: (text) =>
      `Instruct: Given a question about a codebase, retrieve the code that answers it\nQuery: ${text}`,
    piece: plainPiece,
  },
  {
    ref: "ollama:nomic-embed-text",
    provider: "ollama",
    label: "Nomic Embed Text",
    note: "Runs on your Ollama. The smallest one.",
    dimensions: 768,
    sized: false,
    price: 0,
    question: (text) => `search_query: ${text}`,
    piece: (path, text) => `search_document: ${path}\n${text}`,
  },
];

/** "ollama:qwen3-embedding" for "ollama:qwen3-embedding:0.6b". */
const withoutTag = (ref: string) =>
  ref.startsWith("ollama:") ? ref.split(":").slice(0, 2).join(":") : ref;

/** The model of a ref; an Ollama one keeps its tag ("qwen3-embedding:0.6b"). */
export const findEmbeddingModel = (ref: string) => {
  const info = EMBEDDING_MODELS.find((model) => model.ref === withoutTag(ref));
  return info ? { ...info, ref } : null;
};

/** "Gemini Embedding 2 (Gemini)" for a saved ref. */
export const embeddingModelLabel = (ref: string) => {
  const info = findEmbeddingModel(ref);
  const provider = parseModelRef(ref)?.provider;
  if (!info || !provider || !isProviderId(provider)) return ref;
  return `${info.label} (${PROVIDER_CATALOG[provider].label})`;
};

export const embeddingCostUsd = (ref: string, tokens: number) =>
  ((findEmbeddingModel(ref)?.price ?? 0) * tokens) / 1_000_000;

/** The path and the words around each piece, in characters. */
const PIECE_OVERHEAD = 60;

/** What sending this much code will take. */
export const estimateIndexing = (
  ref: string,
  size: { chars: number; pieces: number },
) => {
  const tokens = estimateTokens(size.chars + size.pieces * PIECE_OVERHEAD);
  return { tokens, costUsd: embeddingCostUsd(ref, tokens) };
};
