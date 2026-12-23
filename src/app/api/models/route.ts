import { NextResponse } from "next/server";

import { isSmallModel } from "@/features/conversations/lib/run-profile";
import {
  PROVIDER_IDS,
  formatModelRef,
  isOllamaVisionModel,
  type AvailableModel,
  type AvailableModelsResponse,
  type ProviderAvailability,
} from "@/lib/ai/model-ref";
import {
  discoverOllama,
  formatParameterSize,
  parseParameterCount,
} from "@/lib/ai/ollama";
import { OLLAMA_NUM_CTX, PROVIDERS, getEnvKey } from "@/lib/ai/providers";
import {
  loadServerAiSettings,
  resolveDefaultModelRefs,
} from "@/lib/ai/resolve-model";
import { createRateLimiter, RATE_LIMITS } from "@/lib/api/rate-limit";
import { handleRoute, requireUserId } from "@/lib/api/route";
import { isEncryptionConfigured } from "@/lib/crypto";

const limit = createRateLimiter(RATE_LIMITS.read);

/** "llama3.2:latest" + "3.2B" → "llama3.2 · 3.2B"; other tags stay. */
const withSize = (id: string, size?: string) => {
  const name = id.replace(/:latest$/, "");
  return size ? `${name} · ${size}` : name;
};

type Settings = Awaited<ReturnType<typeof loadServerAiSettings>>;
type Ollama = Awaited<ReturnType<typeof discoverOllama>>;

/** Per provider: where its key comes from and whether it can be used now. */
const describeProviders = (
  settings: Settings,
  ollama: Ollama,
): ProviderAvailability[] =>
  PROVIDER_IDS.map((id) => {
    if (id === "ollama") {
      return {
        id,
        keySource: null,
        hint: null,
        available: ollama.status === "running",
      };
    }
    const userKey = settings?.providerKeys.find((key) => key.provider === id);
    let keySource: "user" | "server" | null = null;
    if (userKey) keySource = "user";
    else if (getEnvKey(id)) keySource = "server";
    return {
      id,
      keySource,
      hint: userKey?.hint ?? null,
      available: keySource !== null,
    };
  });

/** The locally installed Ollama models, as picker entries. */
const ollamaModels = (ollama: Ollama): AvailableModel[] =>
  ollama.models.map((model) => ({
    id: model.id,
    label: withSize(model.id, formatParameterSize(model.parameterSize)),
    tier: "fast" as const,
    vision: model.capabilities
      ? model.capabilities.includes("vision")
      : isOllamaVisionModel(model.id),
    ...(model.capabilities && {
      tools: model.capabilities.includes("tools"),
    }),
    ...(isSmallModel(
      formatModelRef("ollama", model.id),
      parseParameterCount(model.parameterSize),
    ) && { small: true }),
    free: true,
    // Every Ollama run asks for this window (num_ctx), whatever the model.
    context: OLLAMA_NUM_CTX,
    ref: formatModelRef("ollama", model.id),
    provider: "ollama",
    available: true,
  }));

/** A cloud provider's curated models, marked unavailable when it has no key. */
const catalogModels = (
  id: Exclude<ProviderAvailability["id"], "ollama">,
  available: boolean,
): AvailableModel[] => {
  const label = PROVIDERS[id].label;
  const reason = available
    ? undefined
    : `Add ${/^[aeiou]/i.test(label) ? "an" : "a"} ${label} key`;
  return PROVIDERS[id].models.map((model) => ({
    ...model,
    ref: formatModelRef(id, model.id),
    provider: id,
    available,
    reason,
  }));
};

export const GET = handleRoute("models", async () => {
  const userId = await requireUserId();
  limit(userId);

  const settings = await loadServerAiSettings(userId);
  const ollama = await discoverOllama(settings?.ollamaBaseUrl);
  const providers = describeProviders(settings, ollama);

  const models = providers.flatMap(({ id, available }) =>
    id === "ollama" ? ollamaModels(ollama) : catalogModels(id, available),
  );

  const body: AvailableModelsResponse = {
    defaults: await resolveDefaultModelRefs(settings, ollama),
    providers,
    models,
    ollama: { status: ollama.status, baseUrl: ollama.baseUrl },
    canStoreKeys: isEncryptionConfigured(),
  };

  return NextResponse.json(body, {
    headers: { "Cache-Control": "private, no-store" },
  });
});
