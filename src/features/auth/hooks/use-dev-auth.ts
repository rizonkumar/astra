"use client";

import { useCallback } from "react";

import { DEV_AUTH_TOKEN_PATH } from "../lib/dev-auth-shared";

/** Refetch this long before expiry so Convex never holds a stale token. */
const REFRESH_MARGIN_SECONDS = 5 * 60;

let cached: { token: string; expiresAt: number } | null = null;
let inFlight: Promise<string | null> | null = null;

const requestToken = async () => {
  const response = await fetch(DEV_AUTH_TOKEN_PATH, { cache: "no-store" });
  if (!response.ok) {
    console.error(
      `[dev-auth] ${DEV_AUTH_TOKEN_PATH} returned ${response.status}. Run \`npm run dev:auth-setup\` and restart the dev server.`,
    );
    cached = null;
    return null;
  }
  const body: unknown = await response.json();
  if (
    typeof body !== "object" ||
    body === null ||
    typeof (body as { token?: unknown }).token !== "string" ||
    typeof (body as { expiresAt?: unknown }).expiresAt !== "number"
  ) {
    console.error(
      `[dev-auth] ${DEV_AUTH_TOKEN_PATH} returned an unexpected body.`,
    );
    cached = null;
    return null;
  }
  const { token, expiresAt } = body as { token: string; expiresAt: number };
  cached = { token, expiresAt };
  return token;
};

/**
 * DEV-ONLY auth hook for `ConvexProviderWithAuth`: fetches a JWT for the
 * fixed local user from the dev token route, caches it, and refetches it
 * shortly before it expires (or when Convex asks for a fresh one).
 */
export const useDevAuth = () => {
  const fetchAccessToken = useCallback(
    async ({ forceRefreshToken }: { forceRefreshToken: boolean }) => {
      const now = Date.now() / 1000;
      if (
        !forceRefreshToken &&
        cached &&
        cached.expiresAt - REFRESH_MARGIN_SECONDS > now
      ) {
        return cached.token;
      }
      inFlight ??= requestToken()
        .catch((error: unknown) => {
          console.error("[dev-auth] token request failed", error);
          return null;
        })
        .finally(() => {
          inFlight = null;
        });
      return inFlight;
    },
    [],
  );

  return { isLoading: false, isAuthenticated: true, fetchAccessToken };
};
