import { serve } from "inngest/next";

import { inngest } from "@/inngest/client";
import { functions } from "@/inngest/functions";

const handlers = serve({
  client: inngest,
  functions,
});

/**
 * Inngest authenticates its calls with a signature. Without a signing key in
 * production the endpoint would run functions for anyone who can reach it, so
 * it refuses to serve (local `INNGEST_DEV` runs are exempt).
 */
const requiresSigningKey = () =>
  process.env.NODE_ENV === "production" &&
  !process.env.INNGEST_SIGNING_KEY &&
  !process.env.INNGEST_DEV;

const guard =
  <A extends unknown[]>(handler: (...args: A) => Promise<Response>) =>
  (...args: A) => {
    if (requiresSigningKey()) {
      console.error("[inngest] INNGEST_SIGNING_KEY is not set");
      return Promise.resolve(
        Response.json({ error: "Inngest is not configured" }, { status: 503 }),
      );
    }
    return handler(...args);
  };

export const GET = guard(handlers.GET);
export const POST = guard(handlers.POST);
export const PUT = guard(handlers.PUT);
