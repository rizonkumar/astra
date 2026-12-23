import { NextResponse } from "next/server";
import { z } from "zod";

import { checkFigmaToken, FigmaError } from "@/features/figma/server/client";
import { keyHint } from "@/lib/ai/model-ref";
import { sharedRateLimiter } from "@/lib/api/rate-limit";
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

const bodySchema = z.object({ token: secretSchema("token") });

const limit = sharedRateLimiter("secret");

/**
 * Saves the caller's Figma token: checks it with Figma (a rejected token is a
 * 400; when Figma can't be asked it is saved unverified), then stores it
 * encrypted. The token is never logged or sent back.
 */
export const POST = handleRoute("figma/token", async (request: Request) => {
  const userId = await requireUserId();
  await limit(userId);
  if (!isEncryptionConfigured()) {
    throw new HttpError(
      503,
      "Saving tokens is disabled: the server has no FLINT_ENCRYPTION_KEY configured.",
    );
  }
  const { token } = await parseBody(request, bodySchema);

  let verified = false;
  try {
    await checkFigmaToken(token);
    verified = true;
  } catch (error) {
    if (!(error instanceof FigmaError)) throw error;
    if (error.code === "bad_token") {
      throw new HttpError(
        400,
        "Figma rejected this token. Check it and try again.",
      );
    }
    console.warn("[figma/token] couldn't verify the token:", error.code);
  }

  const hint = keyHint(token);
  await convex.mutation(api.figma.upsertTokenForServer, {
    internalKey: getInternalKey(),
    ownerId: userId,
    encryptedToken: encryptSecret(token),
    hint,
  });
  return NextResponse.json({ hint, verified });
});
