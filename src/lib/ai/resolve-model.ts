import "server-only";

import type { LanguageModel } from "ai";

import { api } from "../../../convex/_generated/api";
import type { Doc } from "../../../convex/_generated/dataModel";
import { convex, getInternalKey } from "@/lib/convex-server";
import { decryptSecret } from "@/lib/crypto";

import { AiConfigError } from "./errors";
import {
  PROVIDER_CATALOG,
  PROVIDER_IDS,
  formatModelRef,
  parseModelRef,
  type ModelPurpose,
  type ProviderId,
} from "./model-ref";
import {
  discoverOllama,
  localOllamaMemoryBudget,
  getOllamaModelMeta,
  pickOllamaDefaults,
  resolveOllamaBaseUrl,
  type OllamaStatus,
} from "./ollama";
import {
  reasoningProviderOptions,
  type ReasoningProviderOptions,
} from "./reasoning";
import {
  getDefaultModelOverride,
  getDefaultModelRefs,
  getEnvKey,
  PROVIDERS,
} from "./providers";

export type ServerAiSettings = Doc<"userSettings"> | null;

/** Loads a user's settings (including encrypted keys) via the internal-key Convex query. */
export const loadServerAiSettings = (
  userId: string,
): Promise<ServerAiSettings> =>
  convex.query(api.settings.getForServer, {
    internalKey: getInternalKey(),
    ownerId: userId,
  });

/** The user's own key for a provider, decrypted. */
export const getUserKey = (
  settings: ServerAiSettings,
  provider: ProviderId,
) => {
  const stored = settings?.providerKeys.find(
    (key) => key.provider === provider,
  );
  if (!stored) return undefined;
  try {
    return decryptSecret(stored.encryptedKey);
  } catch {
    throw new AiConfigError(
      `Your saved ${PROVIDER_CATALOG[provider].label} key can't be read anymore. Add it again in Settings → Providers.`,
      provider,
    );
  }
};

/** The cloud providers the user, or a server that shares its keys, has a key for. */
const providersWithKey = (settings: ServerAiSettings) =>
  PROVIDER_IDS.filter(
    (id) =>
      id !== "ollama" &&
      (settings?.providerKeys.some((key) => key.provider === id) ||
        getEnvKey(id) !== undefined),
  );

/** The first model of `provider` that suits the purpose. */
const firstModelRef = (provider: ProviderId, purpose: ModelPurpose) => {
  const { models } = PROVIDER_CATALOG[provider];
  const tier = purpose === "chat" ? "smart" : "fast";
  const model = models.find((entry) => entry.tier === tier) ?? models[0];
  return formatModelRef(provider, model.id);
};

const OLLAMA_STATUS_TTL_MS = 30_000;
const OLLAMA_STATUS_MAX_ENTRIES = 100;
const ollamaStatusCache = new Map<
  string,
  { at: number; status: Promise<OllamaStatus> }
>();

/** `discoverOllama`, remembered briefly so autocomplete doesn't ask on every keystroke. */
const discoverOllamaCached = (baseUrl: string | null | undefined) => {
  const key = baseUrl ?? "";
  const cached = ollamaStatusCache.get(key);
  if (cached && Date.now() - cached.at < OLLAMA_STATUS_TTL_MS) {
    return cached.status;
  }
  const now = Date.now();
  // Drop expired entries so keys that are never asked again don't pile up.
  for (const [cachedKey, entry] of ollamaStatusCache) {
    if (now - entry.at >= OLLAMA_STATUS_TTL_MS) {
      ollamaStatusCache.delete(cachedKey);
    }
  }
  if (ollamaStatusCache.size >= OLLAMA_STATUS_MAX_ENTRIES) {
    const oldest = ollamaStatusCache.keys().next().value;
    if (oldest !== undefined) ollamaStatusCache.delete(oldest);
  }
  const status = discoverOllama(baseUrl);
  ollamaStatusCache.set(key, { at: now, status });
  return status;
};

/**
 * Default model per purpose for this user. With no cloud key anywhere and
 * Ollama running, that is the best installed local model (see
 * `pickOllamaDefaults`) instead of a Gemini model nobody can call. A
 * deployment's FLINT_DEFAULT_*_MODEL wins over that. A default whose provider
 * has no key gives way to a model of a provider that has one.
 */
export const resolveDefaultModelRefs = async (
  settings: ServerAiSettings,
  ollama?: OllamaStatus,
): Promise<Record<ModelPurpose, string>> => {
  const defaults = getDefaultModelRefs();
  const keyed = providersWithKey(settings);
  if (keyed.length > 0) {
    const usable = (purpose: ModelPurpose) => {
      const provider = parseModelRef(defaults[purpose])?.provider;
      return provider === "ollama" || (provider && keyed.includes(provider))
        ? defaults[purpose]
        : firstModelRef(keyed[0], purpose);
    };
    return { chat: usable("chat"), completion: usable("completion") };
  }
  const status =
    ollama ?? (await discoverOllamaCached(settings?.ollamaBaseUrl));
  if (status.status !== "running") return defaults;
  const picked = pickOllamaDefaults(
    status.models,
    localOllamaMemoryBudget(status.baseUrl),
  );
  const local = (purpose: ModelPurpose, modelId?: string) =>
    getDefaultModelOverride(purpose) ??
    (modelId ? formatModelRef("ollama", modelId) : defaults[purpose]);
  return {
    chat: local("chat", picked.chat),
    completion: local("completion", picked.completion),
  };
};

export interface ResolvedModel {
  model: LanguageModel;
  modelRef: string;
  provider: ProviderId;
  /** Reasoning effort for the model, when it has one (chat only). */
  providerOptions?: ReasoningProviderOptions;
  /**
   * False when the model is known not to call tools (Ollama reports it).
   * Only checked when `checkTools` is passed.
   */
  supportsTools?: boolean;
  /**
   * Parameter count of a local (Ollama) model when known, 0 when not. Only
   * set when `checkTools` is passed.
   */
  parameterCount?: number;
}

/** The model a request uses: `modelRef`, else the saved choice, else the default. */
export const pickModelRef = async (
  settings: ServerAiSettings,
  purpose: ModelPurpose,
  modelRef?: string,
) =>
  modelRef ??
  (purpose === "chat" ? settings?.chatModel : settings?.completionModel) ??
  (await resolveDefaultModelRefs(settings))[purpose];

/**
 * Picks the model for a request: explicit `modelRef`, else the user's saved
 * choice for `purpose`, else the server default. Uses the user's own key for
 * the provider when present, otherwise the server's if it shares one.
 */
export async function resolveModel(opts: {
  userId: string;
  purpose: ModelPurpose;
  modelRef?: string;
  /** Pass when already loaded to avoid a second Convex round-trip. */
  settings?: ServerAiSettings;
  /** Also ask Ollama whether the model can call tools (`supportsTools`). */
  checkTools?: boolean;
}): Promise<ResolvedModel> {
  const settings =
    opts.settings === undefined
      ? await loadServerAiSettings(opts.userId)
      : opts.settings;
  const modelRef = await pickModelRef(settings, opts.purpose, opts.modelRef);

  const parsed = parseModelRef(modelRef);
  if (!parsed) {
    throw new AiConfigError(
      `"${modelRef}" isn't a valid model. Pick one in Settings → Models.`,
    );
  }
  const { provider, modelId } = parsed;
  const info = PROVIDERS[provider];
  const providerOptions =
    opts.purpose === "chat"
      ? reasoningProviderOptions(modelRef, settings?.reasoningEfforts)
      : undefined;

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
    return {
      model: info.createModel(modelId, { baseUrl }),
      modelRef,
      provider,
      providerOptions,
      ...(opts.checkTools && (await getOllamaModelMeta(baseUrl, modelId))),
    };
  }

  const apiKey = getUserKey(settings, provider) ?? getEnvKey(provider);
  if (!apiKey) {
    throw new AiConfigError(
      `Add ${/^[aeiou]/i.test(info.label) ? "an" : "a"} ${info.label} key in Settings → Providers.`,
      provider,
    );
  }
  return {
    model: info.createModel(modelId, { apiKey }),
    modelRef,
    provider,
    providerOptions,
  };
}
