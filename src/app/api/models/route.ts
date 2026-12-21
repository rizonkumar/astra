import { NextResponse } from "next/server";

import {
  PROVIDER_IDS,
  formatModelRef,
  isOllamaVisionModel,
  type AvailableModel,
  type AvailableModelsResponse,
  type ProviderAvailability,
} from "@/lib/ai/model-ref";
import { discoverOllama, formatParameterSize } from "@/lib/ai/ollama";
import { OLLAMA_NUM_CTX, PROVIDERS, getEnvKey } from "@/lib/ai/providers";
import {
  loadServerAiSettings,
  resolveDefaultModelRefs,
} from "@/lib/ai/resolve-model";
import { createRateLimiter } from "@/lib/api/rate-limit";
import { handleRoute, requireUserId } from "@/lib/api/route";
import { isEncryptionConfigured } from "@/lib/crypto";

const limit = createRateLimiter({ limit: 30, windowMs: 60_000 });

/** "llama3.2:latest" + "3.2B" → "llama3.2 · 3.2B"; other tags stay. */
const withSize = (id: string, size?: string) => {
  const name = id.replace(/:latest$/, "");
  return size ? `${name} · ${size}` : name;
};

export const GET = handleRoute("models", async () => {
  const userId = await requireUserId();
  limit(userId);

  const settings = await loadServerAiSettings(userId);
  const ollama = await discoverOllama(settings?.ollamaBaseUrl);

  const providers: ProviderAvailability[] = PROVIDER_IDS.map((id) => {
    if (id === "ollama") {
      return {
        id,
        keySource: null,
        hint: null,
        available: ollama.status === "running",
      };
    }
    const userKey = settings?.providerKeys.find((key) => key.provider === id);
    const keySource = userKey ? "user" : getEnvKey(id) ? "server" : null;
    return {
      id,
      keySource,
      hint: userKey?.hint ?? null,
      available: keySource !== null,
    };
  });

  const models = providers.flatMap(({ id, available }): AvailableModel[] => {
    if (id === "ollama") {
      return ollama.models.map((model) => ({
        id: model.id,
        label: withSize(model.id, formatParameterSize(model.parameterSize)),
        tier: "fast" as const,
        vision: model.capabilities
          ? model.capabilities.includes("vision")
          : isOllamaVisionModel(model.id),
        ...(model.capabilities && {
          tools: model.capabilities.includes("tools"),
        }),
        free: true,
        // Every Ollama run asks for this window (num_ctx), whatever the model.
        context: OLLAMA_NUM_CTX,
        ref: formatModelRef(id, model.id),
        provider: id,
        available: true,
      }));
    }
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
  });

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
