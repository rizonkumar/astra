import { NextResponse } from "next/server";
import { z } from "zod";

import { PROVIDER_IDS } from "@/lib/ai/model-ref";
import { PROVIDERS, getEnvKey } from "@/lib/ai/providers";
import { loadServerAiSettings } from "@/lib/ai/resolve-model";
import { createRateLimiter } from "@/lib/api/rate-limit";
import { handleRoute, parseBody, requireUserId } from "@/lib/api/route";
import { decryptSecret } from "@/lib/crypto";

const TEST_TIMEOUT_MS = 5000;

const bodySchema = z.object({
  provider: z.enum(PROVIDER_IDS).exclude(["ollama"]),
});

const limit = createRateLimiter({ limit: 20, windowMs: 60_000 });

export type KeyTestStatus = "valid" | "invalid" | "unverified" | "missing";

/**
 * Settings → Providers "Test connection": one cheap authenticated call with
 * the key the agent would use (the user's, else the server's).
 */
export const POST = handleRoute(
  "settings/keys/test",
  async (request: Request) => {
    const userId = await requireUserId();
    limit(userId);
    const { provider } = await parseBody(request, bodySchema);

    const settings = await loadServerAiSettings(userId);
    const stored = settings?.providerKeys.find(
      (key) => key.provider === provider,
    );
    let apiKey: string | undefined;
    try {
      apiKey = stored ? decryptSecret(stored.encryptedKey) : undefined;
    } catch {
      apiKey = undefined;
    }
    apiKey ??= getEnvKey(provider);

    const respond = (status: KeyTestStatus, ms?: number) =>
      NextResponse.json({ status, ms });

    if (!apiKey) return respond("missing");
    const check = PROVIDERS[provider].verifyKey?.(apiKey);
    if (!check) return respond("unverified");

    const started = Date.now();
    try {
      const response = await fetch(check.url, {
        headers: check.headers,
        signal: AbortSignal.timeout(TEST_TIMEOUT_MS),
        cache: "no-store",
      });
      const ms = Date.now() - started;
      if (response.ok) return respond("valid", ms);
      if (response.status === 401 || response.status === 403) {
        return respond("invalid", ms);
      }
      return respond("unverified", ms);
    } catch {
      return respond("unverified");
    }
  },
);
