/**
 * Client-safe model catalog and model-reference helpers.
 *
 * A model reference is the string `"<provider>:<modelId>"`. The model id may
 * itself contain ':' (Ollama tags like `llama3.2:3b`), so references are split
 * on the first ':' only. Server-only details (env var names, SDK factories)
 * live in `./providers.ts`.
 */

export const PROVIDER_IDS = [
  "google",
  "openai",
  "anthropic",
  "xai",
  "groq",
  "deepseek",
  "openrouter",
  "ollama",
] as const;

export type ProviderId = (typeof PROVIDER_IDS)[number];

export type ModelPurpose = "chat" | "completion";

export type ModelTier = "fast" | "smart";

export interface CatalogModel {
  id: string;
  label: string;
  tier: ModelTier;
  /** Accepts image input. */
  vision: boolean;
  /** Usable on the provider's free tier. */
  free?: boolean;
  /** Context window in tokens. */
  context?: number;
  /** Thinks before answering; the picker offers an effort level. */
  reasoning?: boolean;
}

export interface ProviderInfo {
  id: ProviderId;
  label: string;
  /** Where users create an API key (or install the runtime, for Ollama). */
  keyUrl: string;
  requiresKey: boolean;
  keyPlaceholder: string;
  /** Short note shown next to the provider, e.g. "Free tier available". */
  note?: string;
  /** Curated models; Ollama models are discovered at runtime instead. */
  models: CatalogModel[];
}

export const PROVIDER_CATALOG: Record<ProviderId, ProviderInfo> = {
  google: {
    id: "google",
    label: "Gemini",
    keyUrl: "https://aistudio.google.com/apikey",
    requiresKey: true,
    keyPlaceholder: "AIza…",
    note: "Free tier available",
    models: [
      {
        id: "gemini-3.8-flash",
        label: "Gemini 3.8 Flash",
        tier: "smart",
        vision: true,
        reasoning: true,
        free: true,
        context: 1_048_576,
      },
      {
        id: "gemini-3.5-flash-lite",
        label: "Gemini 3.5 Flash-Lite",
        tier: "fast",
        vision: true,
        reasoning: true,
        free: true,
        context: 1_048_576,
      },
      {
        id: "gemini-3.5-flash",
        label: "Gemini 3.5 Flash",
        tier: "smart",
        vision: true,
        reasoning: true,
        free: true,
        context: 1_048_576,
      },
      {
        id: "gemini-3.1-pro-preview",
        label: "Gemini 3.1 Pro (preview)",
        tier: "smart",
        vision: true,
        reasoning: true,
        context: 1_048_576,
      },
      {
        id: "gemini-2.5-pro",
        label: "Gemini 2.5 Pro",
        tier: "smart",
        vision: true,
        reasoning: true,
        context: 1_048_576,
      },
    ],
  },
  openai: {
    id: "openai",
    label: "OpenAI",
    keyUrl: "https://platform.openai.com/api-keys",
    requiresKey: true,
    keyPlaceholder: "sk-…",
    models: [
      {
        id: "gpt-5.5",
        label: "GPT-5.5",
        tier: "smart",
        vision: true,
        reasoning: true,
        context: 400_000,
      },
      {
        id: "gpt-5.4",
        label: "GPT-5.4",
        tier: "smart",
        vision: true,
        reasoning: true,
        context: 400_000,
      },
      {
        id: "gpt-5.4-mini",
        label: "GPT-5.4 mini",
        tier: "fast",
        vision: true,
        reasoning: true,
        context: 400_000,
      },
      {
        id: "gpt-5.4-nano",
        label: "GPT-5.4 nano",
        tier: "fast",
        vision: true,
        reasoning: true,
        context: 400_000,
      },
      {
        id: "gpt-5.3-codex",
        label: "GPT-5.3 Codex",
        tier: "smart",
        vision: true,
        reasoning: true,
        context: 400_000,
      },
    ],
  },
  anthropic: {
    id: "anthropic",
    label: "Claude",
    keyUrl: "https://console.anthropic.com/settings/keys",
    requiresKey: true,
    keyPlaceholder: "sk-ant-…",
    models: [
      {
        id: "claude-opus-5-5",
        label: "Claude Opus 5.5",
        tier: "smart",
        vision: true,
        reasoning: true,
        context: 200_000,
      },
      {
        id: "claude-sonnet-5-5",
        label: "Claude Sonnet 5.5",
        tier: "smart",
        vision: true,
        reasoning: true,
        context: 200_000,
      },
      {
        id: "claude-haiku-5-5",
        label: "Claude Haiku 5.5",
        tier: "fast",
        vision: true,
        reasoning: true,
        context: 200_000,
      },
    ],
  },
  xai: {
    id: "xai",
    label: "Grok",
    keyUrl: "https://console.x.ai",
    requiresKey: true,
    keyPlaceholder: "xai-…",
    models: [
      { id: "grok-4.7", label: "Grok 4.7", tier: "smart", vision: true },
      {
        id: "grok-4.20-non-reasoning",
        label: "Grok 4.20 (fast)",
        tier: "fast",
        vision: true,
      },
      { id: "grok-3-mini", label: "Grok 3 mini", tier: "fast", vision: false },
    ],
  },
  groq: {
    id: "groq",
    label: "Groq",
    keyUrl: "https://console.groq.com/keys",
    requiresKey: true,
    keyPlaceholder: "gsk_…",
    note: "Free tier available",
    models: [
      {
        id: "openai/gpt-oss-120b",
        label: "GPT-OSS 120B",
        tier: "smart",
        vision: false,
        free: true,
        context: 131_072,
      },
      {
        id: "moonshotai/kimi-k2-instruct-0905",
        label: "Kimi K2",
        tier: "smart",
        vision: false,
        free: true,
        context: 262_144,
      },
      {
        id: "qwen/qwen3.6-27b",
        label: "Qwen 3.6 27B",
        tier: "fast",
        vision: false,
        free: true,
        context: 131_072,
      },
      {
        id: "llama-3.1-8b-instant",
        label: "Llama 3.1 8B Instant",
        tier: "fast",
        vision: false,
        free: true,
        context: 131_072,
      },
    ],
  },
  deepseek: {
    id: "deepseek",
    label: "DeepSeek",
    keyUrl: "https://platform.deepseek.com/api_keys",
    requiresKey: true,
    keyPlaceholder: "sk-…",
    models: [
      {
        id: "deepseek-v4-pro",
        label: "DeepSeek V4 Pro",
        tier: "smart",
        vision: false,
      },
      {
        id: "deepseek-v4-flash",
        label: "DeepSeek V4 Flash",
        tier: "fast",
        vision: false,
      },
    ],
  },
  openrouter: {
    id: "openrouter",
    label: "OpenRouter",
    keyUrl: "https://openrouter.ai/settings/keys",
    requiresKey: true,
    keyPlaceholder: "sk-or-…",
    models: [
      {
        id: "openrouter/auto",
        label: "Auto router",
        tier: "smart",
        vision: true,
      },
      {
        id: "anthropic/claude-sonnet-5.5",
        label: "Claude Sonnet 5.5",
        tier: "smart",
        vision: true,
      },
      { id: "openai/gpt-5.5", label: "GPT-5.5", tier: "smart", vision: true },
      {
        id: "google/gemini-3.8-flash",
        label: "Gemini 3.8 Flash",
        tier: "fast",
        vision: true,
      },
      {
        id: "deepseek/deepseek-v4-flash",
        label: "DeepSeek V4 Flash",
        tier: "fast",
        vision: false,
      },
    ],
  },
  ollama: {
    id: "ollama",
    label: "Ollama",
    keyUrl: "https://ollama.com/download",
    requiresKey: false,
    keyPlaceholder: "",
    note: "Runs locally",
    models: [],
  },
};

export const PROVIDER_LIST: ProviderInfo[] = PROVIDER_IDS.map(
  (id) => PROVIDER_CATALOG[id],
);

/** Built-in defaults: newest stable Gemini Flash / Flash-Lite (both on Google's free tier). */
export const FALLBACK_MODEL_REFS: Record<ModelPurpose, string> = {
  chat: "google:gemini-3.8-flash",
  completion: "google:gemini-3.5-flash-lite",
};

export interface ModelRef {
  provider: ProviderId;
  modelId: string;
}

export const isProviderId = (value: string): value is ProviderId =>
  (PROVIDER_IDS as readonly string[]).includes(value);

/** Parses `"<provider>:<modelId>"`, splitting on the first ':'. Returns null when malformed. */
export const parseModelRef = (ref: string): ModelRef | null => {
  const separator = ref.indexOf(":");
  if (separator <= 0) return null;
  const provider = ref.slice(0, separator);
  const modelId = ref.slice(separator + 1).trim();
  if (!isProviderId(provider) || !modelId) return null;
  return { provider, modelId };
};

export const formatModelRef = (provider: ProviderId, modelId: string) =>
  `${provider}:${modelId}`;

/** Human label for a model reference, falling back to the raw model id. */
export const getModelLabel = (ref: string) => {
  const parsed = parseModelRef(ref);
  if (!parsed) return ref;
  const model = PROVIDER_CATALOG[parsed.provider].models.find(
    (m) => m.id === parsed.modelId,
  );
  return model?.label ?? parsed.modelId;
};

export const REASONING_EFFORTS = ["low", "medium", "high", "max"] as const;
export type ReasoningEffort = (typeof REASONING_EFFORTS)[number];
export const DEFAULT_REASONING_EFFORT: ReasoningEffort = "medium";
export const REASONING_EFFORT_LABEL: Record<ReasoningEffort, string> = {
  low: "Low",
  medium: "Medium",
  high: "High",
  max: "Max",
};

/** Local models known to think before answering (Ollama's `think` option). */
const OLLAMA_REASONING_PATTERN =
  /qwen3|deepseek-r1|gpt-oss|qwq|magistral|phi4-reasoning|cogito/i;

/** Whether the picker offers an effort level (and the run passes one) for a model. */
export const supportsReasoning = (ref: string) => {
  const parsed = parseModelRef(ref);
  if (!parsed) return false;
  if (parsed.provider === "ollama") {
    return OLLAMA_REASONING_PATTERN.test(parsed.modelId);
  }
  return Boolean(
    PROVIDER_CATALOG[parsed.provider].models.find(
      (m) => m.id === parsed.modelId,
    )?.reasoning,
  );
};

/** Ollama doesn't report capabilities, so vision is inferred from the model name. */
const OLLAMA_VISION_PATTERN =
  /llava|vision|qwen2\.5-?vl|qwen3-?vl|gemma3(?!:(?:270m|1b))|gemma4|llama4|mistral-small3|minicpm-v|moondream|granite3\.2-vision/i;

export const isOllamaVisionModel = (modelId: string) =>
  OLLAMA_VISION_PATTERN.test(modelId);

/**
 * Whether a model accepts images. Curated models use the catalog flag;
 * models outside the catalog (e.g. a deployment's env override) are assumed
 * to, so they are never blocked on a guess.
 */
export const supportsVision = (ref: string) => {
  const parsed = parseModelRef(ref);
  if (!parsed) return false;
  if (parsed.provider === "ollama") return isOllamaVisionModel(parsed.modelId);
  const model = PROVIDER_CATALOG[parsed.provider].models.find(
    (m) => m.id === parsed.modelId,
  );
  return model?.vision ?? true;
};

export type KeySource = "user" | "server" | null;

export type OllamaConnection = "running" | "unreachable" | "blocked";

export interface ProviderAvailability {
  id: ProviderId;
  /** Where the key used for this provider comes from; null when none is set. */
  keySource: KeySource;
  /** Last 4 characters of the user's key, when they saved one. */
  hint: string | null;
  available: boolean;
}

export interface AvailableModel extends CatalogModel {
  ref: string;
  provider: ProviderId;
  available: boolean;
  /** Why the model can't be used right now. */
  reason?: string;
  /**
   * False when the model can't call tools (some local Ollama models): it can
   * only answer in Ask mode, from the files attached to the message.
   */
  tools?: boolean;
}

/** Shown when a model without tool calling is used for Agent or Plan mode. */
export const NO_TOOLS_MESSAGE =
  "This model can't use tools; switch to Ask mode or pick another model.";

/** Response of `GET /api/models`. */
export interface AvailableModelsResponse {
  defaults: Record<ModelPurpose, string>;
  providers: ProviderAvailability[];
  models: AvailableModel[];
  ollama: { status: OllamaConnection; baseUrl: string };
  /** False when the server can't store user keys (no FLINT_ENCRYPTION_KEY). */
  canStoreKeys: boolean;
}

/** Last 4 characters of a key, safe to display. */
export const keyHint = (apiKey: string) => apiKey.slice(-4);
