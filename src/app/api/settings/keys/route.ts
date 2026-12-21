import { NextResponse } from "next/server";
import { z } from "zod";

import { PROVIDER_IDS, keyHint } from "@/lib/ai/model-ref";
import { PROVIDERS } from "@/lib/ai/providers";
import { verifyProviderKey } from "@/lib/ai/verify-key";
import { createRateLimiter, RATE_LIMITS } from "@/lib/api/rate-limit";
import {
  HttpError,
  handleRoute,
  parseBody,
  requireUserId,
} from "@/lib/api/route";
import { secretSchema } from "@/lib/api/schemas";
import { convex, getInternalKey } from "@/lib/convex-server";
import { encryptSecret, isEncryptionConfigured } from "@/lib/crypto";

import { api } from "../../../../../convex/_generated/api";

const VERIFY_TIMEOUT_MS = 5000;

const bodySchema = z.object({
  provider: z.enum(PROVIDER_IDS).exclude(["ollama"]),
  apiKey: secretSchema("key"),
});

const limit = createRateLimiter(RATE_LIMITS.secret);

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

  const { status: verification } = await verifyProviderKey(
    provider,
    apiKey,
    VERIFY_TIMEOUT_MS,
  );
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
