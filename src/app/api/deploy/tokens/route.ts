import { NextResponse } from "next/server";
import { z } from "zod";

import { DeployApiError } from "@/features/deploy/server/http";
import { verifyNetlifyToken } from "@/features/deploy/server/netlify";
import { verifyVercelToken } from "@/features/deploy/server/vercel";
import { DEPLOY_TARGETS } from "@/features/deploy/lib/targets";
import { keyHint } from "@/lib/ai/model-ref";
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

const bodySchema = z.object({
  target: z.enum(["vercel", "netlify"]),
  token: secretSchema("token"),
});

const limit = createRateLimiter(RATE_LIMITS.secret);

const VERIFY_TIMEOUT_MS = 8000;

/** Fetch with a short timeout, for the token check only. */
const quickFetch: typeof fetch = (input, init) =>
  fetch(input, { ...init, signal: AbortSignal.timeout(VERIFY_TIMEOUT_MS) });

/**
 * Saves a deploy token: checks it with the host (a rejected token is a
 * 400; an unreachable host saves it unverified), then stores it encrypted.
 * The token is never logged or sent back.
 */
export const POST = handleRoute("deploy/tokens", async (request: Request) => {
  const userId = await requireUserId();
  limit(userId);
  if (!isEncryptionConfigured()) {
    throw new HttpError(
      503,
      "Saving tokens is disabled: the server has no FLINT_ENCRYPTION_KEY configured.",
    );
  }
  const { target, token } = await parseBody(request, bodySchema);
  const label = DEPLOY_TARGETS[target].label;

  let verified = false;
  try {
    if (target === "vercel") await verifyVercelToken(quickFetch, token);
    else await verifyNetlifyToken(quickFetch, token);
    verified = true;
  } catch (error) {
    if (error instanceof DeployApiError && error.isAuth) {
      throw new HttpError(
        400,
        `${label} rejected this token. Check it and try again.`,
      );
    }
    // Unreachable host or 5xx: save it unverified, but leave a trace (never the token).
    console.warn(
      `[deploy/tokens] couldn't verify the ${target} token:`,
      error instanceof Error ? error.name : "error",
    );
  }

  const hint = keyHint(token);
  await convex.mutation(api.deployments.upsertTokenForServer, {
    internalKey: getInternalKey(),
    ownerId: userId,
    target,
    encryptedToken: encryptSecret(token),
    hint,
  });
  return NextResponse.json({ target, hint, verified });
});
