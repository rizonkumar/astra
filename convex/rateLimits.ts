import { v } from "convex/values";

import { mutation } from "./_generated/server";
import { validateInternalKey } from "./lib/guards";
import { rateLimitName, takeRate } from "./lib/rateLimits";

/** For the Next.js routes: seconds to wait, or 0 when the request may go on. */
export const take = mutation({
  args: { internalKey: v.string(), userId: v.string(), name: rateLimitName },
  handler: async (ctx, { internalKey, userId, name }) => {
    validateInternalKey(internalKey);
    return await takeRate(ctx, name, userId);
  },
});
