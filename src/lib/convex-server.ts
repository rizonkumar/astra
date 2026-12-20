import "server-only";

import { ConvexHttpClient } from "convex/browser";

/**
 * Convex client for trusted server code (route handlers, Inngest functions).
 * Functions in `convex/system.ts` and `convex/settings.ts` that accept an
 * `internalKey` must be called with `getInternalKey()`.
 */
export const convex = new ConvexHttpClient(
  process.env.NEXT_PUBLIC_CONVEX_URL ?? "https://missing-convex-url.invalid",
);

export const getInternalKey = () => {
  const key = process.env.FLINT_CONVEX_INTERNAL_KEY;
  if (!key) {
    throw new Error("FLINT_CONVEX_INTERNAL_KEY is not configured");
  }
  return key;
};
