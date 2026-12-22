import "server-only";

import { api } from "../../../convex/_generated/api";
import type { RateLimitName } from "../../../convex/lib/rateLimits";
import { convex, getInternalKey } from "@/lib/convex-server";

import { HttpError } from "./route";

interface RateLimitOptions {
  /** Max requests per window. */
  limit: number;
  windowMs: number;
}

/** Most distinct keys tracked at once; the oldest are dropped beyond this. */
const MAX_KEYS = 10_000;

const MINUTE_MS = 60_000;

const tooMany = (seconds: number) =>
  new HttpError(429, `Too many requests. Try again in ${seconds}s.`, {
    "Retry-After": String(seconds),
  });

/**
 * A limit counted in Convex, so it is the same however many servers run.
 * Routes with the same name share one allowance (`convex/lib/rateLimits.ts`).
 */
export const sharedRateLimiter =
  (name: RateLimitName) => async (userId: string) => {
    const wait = await convex.mutation(api.rateLimits.take, {
      internalKey: getInternalKey(),
      userId,
      name,
    });
    if (wait > 0) throw tooMany(wait);
  };

/** Presets for `createRateLimiter`. */
export const RATE_LIMITS = {
  /** Cheap authenticated reads. */
  read: { limit: 120, windowMs: MINUTE_MS },
} as const satisfies Record<string, RateLimitOptions>;

/**
 * Sliding-window rate limiter kept in process memory: no round trip, but each
 * server counts for itself. For cheap requests that come often, where it only
 * has to stop a runaway client; anything else uses `sharedRateLimiter`.
 */
export const createRateLimiter = ({ limit, windowMs }: RateLimitOptions) => {
  const hits = new Map<string, number[]>();
  let lastSweep = Date.now();

  const sweep = (now: number) => {
    if (now - lastSweep < windowMs) return;
    lastSweep = now;
    for (const [key, times] of hits) {
      if (times[times.length - 1] <= now - windowMs) hits.delete(key);
    }
  };

  /** Records a hit for `key`, throwing a 429 `HttpError` when over the limit. */
  return (key: string) => {
    const now = Date.now();
    sweep(now);
    const recent = (hits.get(key) ?? []).filter((t) => t > now - windowMs);
    if (recent.length >= limit) {
      hits.set(key, recent);
      const retryInSeconds = Math.ceil((recent[0] + windowMs - now) / 1000);
      throw tooMany(retryInSeconds);
    }
    recent.push(now);
    if (!hits.has(key) && hits.size >= MAX_KEYS) {
      const oldest = hits.keys().next().value;
      if (oldest !== undefined) hits.delete(oldest);
    }
    hits.set(key, recent);
  };
};
