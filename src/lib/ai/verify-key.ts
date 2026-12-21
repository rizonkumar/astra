import "server-only";

import type { ProviderId } from "./model-ref";
import { PROVIDERS } from "./providers";

export type KeyVerification = "valid" | "invalid" | "unverified";

/**
 * Makes the provider's cheap authenticated call; only a 401/403 counts as a
 * bad key. A network failure or other status is "unverified" (and logged,
 * without the key), so a provider outage never blocks saving a key.
 */
export const verifyProviderKey = async (
  provider: ProviderId,
  apiKey: string,
  timeoutMs: number,
): Promise<{ status: KeyVerification; ms?: number }> => {
  const check = PROVIDERS[provider].verifyKey?.(apiKey);
  if (!check) return { status: "unverified" };
  const started = Date.now();
  try {
    const response = await fetch(check.url, {
      headers: check.headers,
      signal: AbortSignal.timeout(timeoutMs),
      cache: "no-store",
    });
    const ms = Date.now() - started;
    if (response.ok) return { status: "valid", ms };
    if (response.status === 401 || response.status === 403) {
      return { status: "invalid", ms };
    }
    console.warn(`[verify-key] ${provider} answered ${response.status}`);
    return { status: "unverified", ms };
  } catch (error) {
    console.warn(
      `[verify-key] couldn't reach ${provider}:`,
      error instanceof Error ? error.name : "error",
    );
    return { status: "unverified" };
  }
};
