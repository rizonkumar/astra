import "server-only";

import { convex, getInternalKey } from "@/lib/convex-server";
import { decryptSecret } from "@/lib/crypto";

import { api } from "../../../../convex/_generated/api";
import { NO_TOKEN_MESSAGE } from "../lib/errors";
import { FigmaError } from "./client";

/** The person's own Figma token, or a `FigmaError`. Never log the result. */
export const requireFigmaToken = async (userId: string) => {
  const encrypted = await convex.query(api.figma.getTokenForServer, {
    internalKey: getInternalKey(),
    ownerId: userId,
  });
  if (!encrypted) throw new FigmaError("no_token", NO_TOKEN_MESSAGE);
  try {
    return decryptSecret(encrypted);
  } catch {
    // Saved under another FLINT_ENCRYPTION_KEY.
    throw new FigmaError(
      "bad_token",
      "Your saved Figma token can't be read any more. Save it again in Settings.",
    );
  }
};
