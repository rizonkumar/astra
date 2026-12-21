import "server-only";

import { HttpError } from "./route";

interface RateLimitOptions {
  /** Max requests per window. */
  limit: number;
  windowMs: number;
}

/** Most distinct keys tracked at once; the oldest are dropped beyond this. */
const MAX_KEYS = 10_000;

const MINUTE_MS = 60_000;

/** Shared presets so a route names its tier instead of repeating numbers. */
export const RATE_LIMITS = {
  /** Starts an agent run (LLM spend) or other costly work. */
  expensive: { limit: 20, windowMs: MINUTE_MS },
  /** Writes to GitHub or another external service. */
  write: { limit: 30, windowMs: MINUTE_MS },
  /** Saves or checks a credential: tight, since each call may hit a third party. */
  secret: { limit: 10, windowMs: MINUTE_MS },
  /** Cheap authenticated reads. */
  read: { limit: 120, windowMs: MINUTE_MS },
} as const satisfies Record<string, RateLimitOptions>;

/**
 * Sliding-window rate limiter kept in process memory.
 *
 * Limitation: state is per server instance and resets on restart, so on
 * serverless or multi-instance deployments the effective limit is
 * `limit × instances`. Good enough to stop a runaway client; swap for a
 * shared store (e.g. Redis) if strict limits matter.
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
      throw new HttpError(
        429,
        `Too many requests. Try again in ${retryInSeconds}s.`,
        { "Retry-After": String(retryInSeconds) },
      );
    }
    recent.push(now);
    if (!hits.has(key) && hits.size >= MAX_KEYS) {
      const oldest = hits.keys().next().value;
      if (oldest !== undefined) hits.delete(oldest);
    }
    hits.set(key, recent);
  };
};
