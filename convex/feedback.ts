/**
 * Messages people send from "Send feedback". Read them in the Convex
 * dashboard, or with `npx convex run feedback:recent`.
 */
import { ConvexError, v } from "convex/values";

import { internalQuery, mutation } from "./_generated/server";
import { MAX_FEEDBACK_CHARS } from "./lib/feedbackLimits";
import { verifyAuth } from "./lib/guards";
import { takeRate } from "./lib/rateLimits";
import { cutText } from "./lib/text";
import { feedbackKind } from "./schema";

const MAX_DETAIL_CHARS = 300;

const detail = (value: string | undefined) =>
  cutText(value?.trim() ?? "", 0, MAX_DETAIL_CHARS) || undefined;

export const send = mutation({
  args: {
    kind: feedbackKind,
    message: v.string(),
    /** Left out when the sender unticks them. */
    page: v.optional(v.string()),
    browser: v.optional(v.string()),
    version: v.string(),
  },
  handler: async (ctx, args) => {
    const { subject: userId } = await verifyAuth(ctx);
    const message = args.message.trim();
    if (!message) throw new ConvexError("Write a few words first");
    if (message.length > MAX_FEEDBACK_CHARS) {
      throw new ConvexError(
        `Keep it under ${MAX_FEEDBACK_CHARS.toLocaleString("en-US")} characters`,
      );
    }
    if ((await takeRate(ctx, "feedback", userId)) > 0) {
      throw new ConvexError(
        "That's a lot of messages in an hour. Try again later.",
      );
    }
    await ctx.db.insert("feedback", {
      userId,
      kind: args.kind,
      message,
      page: detail(args.page),
      browser: detail(args.browser),
      version: detail(args.version) ?? "unknown",
    });
  },
});

export const recent = internalQuery({
  args: { limit: v.optional(v.number()) },
  handler: (ctx, { limit = 50 }) =>
    ctx.db.query("feedback").order("desc").take(limit),
});
