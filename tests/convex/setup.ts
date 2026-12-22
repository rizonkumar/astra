/// <reference types="vite/client" />
import rateLimiter from "@convex-dev/rate-limiter/test";
import { convexTest } from "convex-test";

import schema from "../../convex/schema";

/**
 * Every Convex function module (single-dot `.ts` files, so `*.test.ts` are
 * left out), for convex-test. The tests live outside `convex/` so the
 * running `convex dev` never pushes or typechecks them as functions.
 */
export const modules = import.meta.glob([
  "../../convex/**/*.{ts,js}",
  "!../../convex/**/*.*.{ts,js}",
]);

export const OWNER = "user_owner";
export const STRANGER = "user_stranger";

export const setup = () => {
  const t = convexTest(schema, modules);
  rateLimiter.register(t);
  return {
    t,
    asOwner: t.withIdentity({ subject: OWNER, name: "Owner" }),
    asStranger: t.withIdentity({ subject: STRANGER, name: "Stranger" }),
  };
};
