import { NextResponse } from "next/server";
import { z } from "zod";

import { api } from "../../../../../convex/_generated/api";
import { PROVIDERS } from "@/lib/ai/providers";
import { PROVIDER_IDS, keyHint, type ProviderId } from "@/lib/ai/model-ref";
import { createRateLimiter } from "@/lib/api/rate-limit";
import {
  HttpError,
  handleRoute,
  parseBody,
  requireUserId,
} from "@/lib/api/route";
import { convex, getInternalKey } from "@/lib/convex-server";
import { encryptSecret, isEncryptionConfigured } from "@/lib/crypto";

const VERIFY_TIMEOUT_MS = 5000;

const bodySchema = z.object({
  provider: z.enum(PROVIDER_IDS).exclude(["ollama"]),
  apiKey: z
    .string()
    .trim()
    .min(8, "That key looks too short")
    .max(512, "That key looks too long")
    .regex(/^[\x21-\x7e]+$/, "Keys can't contain spaces or special characters"),
});

const limit = createRateLimiter({ limit: 10, windowMs: 60_000 });

type Verification = "valid" | "invalid" | "unverified";

/** Makes a cheap authenticated call; only a 401/403 counts as a bad key. */
const verifyKey = async (
  provider: ProviderId,
  apiKey: string,
): Promise<Verification> => {
  const request = PROVIDERS[provider].verifyKey?.(apiKey);
  if (!request) return "unverified";
  try {
    const response = await fetch(request.url, {
      headers: request.headers,
      signal: AbortSignal.timeout(VERIFY_TIMEOUT_MS),
      cache: "no-store",
    });
    if (response.ok) return "valid";
    if (response.status === 401 || response.status === 403) return "invalid";
    return "unverified";
  } catch {
    return "unverified";
  }
};

export const POST = handleRoute("settings/keys", async (request: Request) => {
  const userId = await requireUserId();
  limit(userId);

  if (!isEncryptionConfigured()) {
    throw new HttpError(
      503,
      "Saving keys is disabled: the server has no FLINT_ENCRYPTION_KEY configured.",
    );
  }

  const { provider, apiKey } = await parseBody(request, bodySchema);
  const label = PROVIDERS[provider].label;

  const verification = await verifyKey(provider, apiKey);
  if (verification === "invalid") {
    throw new HttpError(
      400,
      `${label} rejected this key. Double-check it and try again.`,
    );
  }

  const hint = keyHint(apiKey);
  await convex.mutation(api.settings.upsertKeyForServer, {
    internalKey: getInternalKey(),
    ownerId: userId,
    provider,
    encryptedKey: encryptSecret(apiKey),
    hint,
  });

  return NextResponse.json({
    provider,
    hint,
    verified: verification === "valid",
  });
});
