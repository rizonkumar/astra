import "server-only";

import type { LanguageModel } from "ai";

import { api } from "../../../convex/_generated/api";
import type { Doc } from "../../../convex/_generated/dataModel";
import { convex, getInternalKey } from "@/lib/convex-server";
import { decryptSecret } from "@/lib/crypto";

import { AiConfigError } from "./errors";
import {
  PROVIDER_CATALOG,
  parseModelRef,
  type ModelPurpose,
  type ProviderId,
} from "./model-ref";
import { resolveOllamaBaseUrl } from "./ollama";
import {
  reasoningProviderOptions,
  type ReasoningProviderOptions,
} from "./reasoning";
import { getDefaultModelRef, getEnvKey, PROVIDERS } from "./providers";

export type ServerAiSettings = Doc<"userSettings"> | null;

/** Loads a user's settings (including encrypted keys) via the internal-key Convex query. */
export const loadServerAiSettings = (
  userId: string,
): Promise<ServerAiSettings> =>
  convex.query(api.settings.getForServer, {
    internalKey: getInternalKey(),
    ownerId: userId,
  });

const getUserKey = (settings: ServerAiSettings, provider: ProviderId) => {
  const stored = settings?.providerKeys.find(
    (key) => key.provider === provider,
  );
  if (!stored) return undefined;
  try {
    return decryptSecret(stored.encryptedKey);
  } catch {
    throw new AiConfigError(
      `Your saved ${PROVIDER_CATALOG[provider].label} key can't be read anymore. Add it again in Settings → Models.`,
      provider,
    );
  }
};

export interface ResolvedModel {
  model: LanguageModel;
  modelRef: string;
  provider: ProviderId;
  /** Reasoning effort for the model, when it has one (chat only). */
  providerOptions?: ReasoningProviderOptions;
}

/**
 * Picks the model for a request: explicit `modelRef`, else the user's saved
 * choice for `purpose`, else the server default. Uses the user's own key for
 * the provider when present, otherwise the server env key.
 */
export async function resolveModel(opts: {
  userId: string;
  purpose: ModelPurpose;
  modelRef?: string;
  /** Pass when already loaded to avoid a second Convex round-trip. */
  settings?: ServerAiSettings;
}): Promise<ResolvedModel> {
  const settings =
    opts.settings === undefined
      ? await loadServerAiSettings(opts.userId)
      : opts.settings;
  const savedRef =
    opts.purpose === "chat" ? settings?.chatModel : settings?.completionModel;
  const modelRef =
    opts.modelRef ?? savedRef ?? getDefaultModelRef(opts.purpose);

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
        "This Ollama URL isn't allowed on a hosted server. Use a public URL in Settings → Models.",
        provider,
      );
    }
    return {
      model: info.createModel(modelId, { baseUrl }),
      modelRef,
      provider,
      providerOptions,
    };
  }

  const apiKey = getUserKey(settings, provider) ?? getEnvKey(provider);
  if (!apiKey) {
    throw new AiConfigError(
      `Add ${/^[aeiou]/i.test(info.label) ? "an" : "a"} ${info.label} key in Settings → Models.`,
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
