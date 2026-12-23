/**
 * How often one person may do what costs money or reaches another service.
 * Counted in the database, so it holds however many servers the app runs on.
 */
import { HOUR, MINUTE, RateLimiter } from "@convex-dev/rate-limiter";
import { v, type Infer } from "convex/values";

import { components } from "../_generated/api";
import type { MutationCtx } from "../_generated/server";

export const rateLimitName = v.union(
  /** Starts an agent run or another model call. */
  v.literal("run"),
  /** Writes to GitHub or another outside service. */
  v.literal("write"),
  /** Saves or checks a credential, each time asking a third party. */
  v.literal("secret"),
  v.literal("deploy"),
  /** Asks for a place to upload a file to. */
  v.literal("upload"),
  v.literal("feedback"),
  /** Makes or updates a thread's public page, which reads the whole thread. */
  v.literal("share"),
);
export type RateLimitName = Infer<typeof rateLimitName>;

export const RATE_LIMITS = {
  run: { kind: "token bucket", rate: 30, period: MINUTE },
  write: { kind: "token bucket", rate: 30, period: MINUTE },
  secret: { kind: "token bucket", rate: 10, period: MINUTE },
  deploy: { kind: "token bucket", rate: 10, period: MINUTE },
  // A folder with many images is uploaded in one go.
  upload: { kind: "token bucket", rate: 300, period: MINUTE, capacity: 2000 },
  feedback: { kind: "token bucket", rate: 10, period: HOUR },
  share: { kind: "token bucket", rate: 10, period: MINUTE },
} as const satisfies Record<RateLimitName, object>;

const limiter = new RateLimiter(components.rateLimiter, RATE_LIMITS);

/** Counts one use. Returns the seconds to wait when it is one too many, else 0. */
export const takeRate = async (
  ctx: MutationCtx,
  name: RateLimitName,
  userId: string,
) => {
  const { ok, retryAfter } = await limiter.limit(ctx, name, { key: userId });
  return ok ? 0 : Math.max(1, Math.ceil((retryAfter ?? 0) / 1000));
};

/** Forgets what someone used, when their account goes. */
export const forgetRates = async (ctx: MutationCtx, userId: string) => {
  for (const name of Object.keys(RATE_LIMITS) as RateLimitName[]) {
    await limiter.reset(ctx, name, { key: userId });
  }
};
