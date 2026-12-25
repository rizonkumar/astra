/**
 * Settings → Agent → Slack and Discord: where someone gets messages about
 * their runs, and the queue of messages to send. The address is encrypted on
 * the Next.js server, so whatever needs it goes through the internal-key
 * functions; the rest comes straight from the browser.
 */
import { ConvexError, v, type Infer } from "convex/values";

import type { Doc, Id } from "./_generated/dataModel";
import {
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import {
  chatRuns,
  chatService,
  CLAIM_MS,
  deleteNoticesOf,
  listWebhooks,
  MAX_CHAT_WEBHOOKS,
  MAX_WEBHOOK_NAME,
  NOTICE_BACKOFF_MS,
  NOTICE_TTL_MS,
  wantsNotice,
} from "./lib/chatWebhooks";
import { validateInternalKey, verifyAuth } from "./lib/guards";
import { noticeStatus, RUN_NOTICES } from "./lib/notices";
import { readNoticeThread } from "./lib/noticeThread";
import { cutText } from "./lib/text";
import { checkProjects } from "./mcp";

const MAX_ENCRYPTED_URL = 4096;
const MAX_ERROR = 300;
/** Notices looked at per check; the rest wait for the next one. */
const MAX_DUE = 200;

/** How a try to send a message went. */
const outcome = v.union(
  v.object({ kind: v.literal("sent") }),
  /** Not delivered, and worth another try, after `waitMs` if given. */
  v.object({
    kind: v.literal("retry"),
    error: v.string(),
    waitMs: v.optional(v.number()),
  }),
  v.object({ kind: v.literal("failed"), error: v.string() }),
  /** The service says the webhook no longer exists. */
  v.object({ kind: v.literal("gone"), error: v.string() }),
);
export type ChatOutcome = Infer<typeof outcome>;

/** What the browser may know: everything but the address. */
const toPublic = (webhook: Doc<"chatWebhooks">) => ({
  _id: webhook._id,
  service: webhook.service,
  name: webhook.name ?? null,
  hint: webhook.hint,
  enabled: webhook.enabled,
  gone: webhook.gone ?? false,
  events: webhook.events,
  runs: webhook.runs,
  scope: webhook.scope,
  projectIds: webhook.projectIds,
  lastSentAt: webhook.lastSentAt ?? null,
  lastError: webhook.lastError ?? null,
  lastErrorAt: webhook.lastErrorAt ?? null,
});

const getOwned = async (
  ctx: QueryCtx,
  ownerId: string,
  id: Id<"chatWebhooks">,
) => {
  const webhook = await ctx.db.get(id);
  if (webhook?.ownerId !== ownerId) {
    throw new ConvexError("That webhook no longer exists");
  }
  return webhook;
};

/* ─────────────────────────────── Settings ─────────────────────────────── */

export const list = query({
  args: {},
  handler: async (ctx) => {
    const { subject } = await verifyAuth(ctx);
    return (await listWebhooks(ctx, subject)).map(toPublic);
  },
});

export const update = mutation({
  args: {
    id: v.id("chatWebhooks"),
    enabled: v.optional(v.boolean()),
    events: v.optional(v.array(noticeStatus)),
    runs: v.optional(chatRuns),
    scope: v.optional(v.union(v.literal("all"), v.literal("projects"))),
    projectIds: v.optional(v.array(v.id("projects"))),
  },
  handler: async (ctx, { id, ...args }) => {
    const { subject } = await verifyAuth(ctx);
    const webhook = await getOwned(ctx, subject, id);
    await ctx.db.patch(id, {
      ...(args.enabled !== undefined && { enabled: args.enabled }),
      // Turned on again by hand: the next message shows whether it works.
      ...(args.enabled && {
        gone: undefined,
        lastError: undefined,
        lastErrorAt: undefined,
      }),
      ...(args.events && { events: [...new Set(args.events)] }),
      ...(args.runs && { runs: args.runs }),
      ...(args.scope && { scope: args.scope }),
      ...(args.projectIds && {
        projectIds: await checkProjects(
          ctx,
          subject,
          args.projectIds,
          webhook.projectIds,
        ),
      }),
    });
    // What waited while it was on is old news when it is turned on again.
    if (args.enabled === false) await deleteNoticesOf(ctx, id);
  },
});

export const remove = mutation({
  args: { id: v.id("chatWebhooks") },
  handler: async (ctx, { id }) => {
    const { subject } = await verifyAuth(ctx);
    await getOwned(ctx, subject, id);
    await deleteNoticesOf(ctx, id);
    await ctx.db.delete(id);
  },
});

/** Adds a webhook, or changes the name and, if given, the address of one. */
export const saveForServer = mutation({
  args: {
    internalKey: v.string(),
    ownerId: v.string(),
    id: v.optional(v.id("chatWebhooks")),
    name: v.string(),
    address: v.optional(
      v.object({
        service: chatService,
        encryptedUrl: v.string(),
        hint: v.string(),
        fingerprint: v.string(),
      }),
    ),
  },
  handler: async (ctx, { ownerId, id, address, ...args }) => {
    validateInternalKey(args.internalKey);
    const name = cutText(args.name.trim(), 0, MAX_WEBHOOK_NAME) || undefined;
    if (address && address.encryptedUrl.length > MAX_ENCRYPTED_URL) {
      throw new ConvexError("That address is too long");
    }
    const webhooks = await listWebhooks(ctx, ownerId);
    if (
      address &&
      webhooks.some(
        (webhook) =>
          webhook._id !== id && webhook.fingerprint === address.fingerprint,
      )
    ) {
      throw new ConvexError("You already added this webhook");
    }

    if (id) {
      await getOwned(ctx, ownerId, id);
      // How sending to the old address goes says nothing about the new one.
      if (address) await deleteNoticesOf(ctx, id);
      await ctx.db.patch(id, {
        name,
        ...(address && {
          ...address,
          enabled: true,
          gone: undefined,
          lastSentAt: undefined,
          lastError: undefined,
          lastErrorAt: undefined,
          notBefore: undefined,
        }),
      });
      return id;
    }
    if (!address) throw new ConvexError("Add the webhook's address");
    if (webhooks.length >= MAX_CHAT_WEBHOOKS) {
      throw new ConvexError(`You can add at most ${MAX_CHAT_WEBHOOKS}`);
    }
    return await ctx.db.insert("chatWebhooks", {
      ownerId,
      name,
      ...address,
      enabled: true,
      events: Object.keys(RUN_NOTICES) as (keyof typeof RUN_NOTICES)[],
      runs: "all",
      scope: "all",
      projectIds: [],
    });
  },
});

/** Someone's encrypted addresses, or only one, for trusted server code. */
export const getForServer = query({
  args: {
    internalKey: v.string(),
    ownerId: v.string(),
    id: v.optional(v.id("chatWebhooks")),
  },
  handler: async (ctx, { internalKey, ownerId, id }) => {
    validateInternalKey(internalKey);
    return (await listWebhooks(ctx, ownerId))
      .filter((webhook) => !id || webhook._id === id)
      .map(({ service, encryptedUrl }) => ({ service, encryptedUrl }));
  },
});

/* ──────────────────────────────── Sending ──────────────────────────────── */

/** Keeps how a try went where the user sees it. */
const recordOutcome = async (
  ctx: MutationCtx,
  webhook: Doc<"chatWebhooks">,
  result: ChatOutcome,
) => {
  const now = Date.now();
  if (result.kind === "sent") {
    await ctx.db.patch(webhook._id, {
      lastSentAt: now,
      lastError: undefined,
      lastErrorAt: undefined,
      notBefore: undefined,
      // It was turned off because it was gone, and it is back.
      ...(webhook.gone && { gone: undefined, enabled: true }),
    });
    return;
  }
  await ctx.db.patch(webhook._id, {
    lastError: cutText(result.error, 0, MAX_ERROR),
    lastErrorAt: now,
    ...(result.kind === "retry" &&
      result.waitMs !== undefined && { notBefore: now + result.waitMs }),
    ...(result.kind === "gone" && { gone: true, enabled: false }),
  });
  if (result.kind === "gone") await deleteNoticesOf(ctx, webhook._id);
};

/** When this thread's next waiting notice is due; null when none waits. */
const nextDue = async (
  ctx: QueryCtx,
  conversationId: Id<"conversations">,
): Promise<number | null> => {
  const notices = await ctx.db
    .query("chatNotices")
    .withIndex("by_conversation", (q) => q.eq("conversationId", conversationId))
    .collect();
  const times = notices
    .filter((notice) => !notice.claimed)
    .map((notice) => notice.nextAttemptAt);
  return times.length > 0 ? Math.min(...times) : null;
};

/** Threads with a notice that is due, for the check that catches lost ones. */
export const waiting = query({
  args: { internalKey: v.string(), now: v.number() },
  handler: async (ctx, { internalKey, now }) => {
    validateInternalKey(internalKey);
    const due = await ctx.db
      .query("chatNotices")
      .withIndex("by_next_attempt", (q) => q.lte("nextAttemptAt", now))
      .take(MAX_DUE);
    return [...new Set(due.map((notice) => notice.conversationId))];
  },
});

/**
 * Takes a thread's due notices for sending. A notice is taken by one server
 * only, and one whose server disappeared isn't sent again: it may have
 * arrived, and twice is worse than a line in Settings.
 */
export const claim = mutation({
  args: { internalKey: v.string(), conversationId: v.id("conversations") },
  handler: async (ctx, { internalKey, conversationId }) => {
    validateInternalKey(internalKey);
    const now = Date.now();
    const notices = await ctx.db
      .query("chatNotices")
      .withIndex("by_conversation", (q) =>
        q.eq("conversationId", conversationId),
      )
      .collect();
    const thread = await ctx.db.get(conversationId);
    const claimed = [];
    for (const notice of notices) {
      if (notice.nextAttemptAt > now) continue;
      const webhook = await ctx.db.get(notice.webhookId);
      const content = await readNoticeThread(
        ctx,
        conversationId,
        notice.status,
        notice.ownerId,
      );
      if (notice.claimed) {
        await ctx.db.delete(notice._id);
        if (webhook) {
          await recordOutcome(ctx, webhook, {
            kind: "failed",
            error:
              "Flint was interrupted while it sent a message, which may not have arrived.",
          });
        }
        continue;
      }
      if (
        !webhook ||
        !thread ||
        !content ||
        notice._creationTime <= now - NOTICE_TTL_MS ||
        !wantsNotice(webhook, thread, notice.status)
      ) {
        await ctx.db.delete(notice._id);
        continue;
      }
      if (webhook.notBefore !== undefined && webhook.notBefore > now) {
        await ctx.db.patch(notice._id, { nextAttemptAt: webhook.notBefore });
        continue;
      }
      await ctx.db.patch(notice._id, {
        claimed: true,
        attempts: notice.attempts + 1,
        nextAttemptAt: now + CLAIM_MS,
      });
      claimed.push({
        noticeId: notice._id,
        service: webhook.service,
        encryptedUrl: webhook.encryptedUrl,
        status: notice.status,
        title: content.title,
        projectName: content.projectName,
        projectId: content.projectId,
      });
    }
    return { notices: claimed, nextAt: await nextDue(ctx, conversationId) };
  },
});

/** Records how sending claimed notices went. Returns when to look again. */
export const settle = mutation({
  args: {
    internalKey: v.string(),
    conversationId: v.id("conversations"),
    results: v.array(v.object({ noticeId: v.id("chatNotices"), outcome })),
  },
  handler: async (ctx, { internalKey, conversationId, results }) => {
    validateInternalKey(internalKey);
    const now = Date.now();
    for (const { noticeId, outcome: result } of results) {
      const notice = await ctx.db.get(noticeId);
      // Settled already, or its webhook was removed or turned off meanwhile.
      if (!notice?.claimed) continue;
      const webhook = await ctx.db.get(notice.webhookId);
      if (!webhook) {
        await ctx.db.delete(noticeId);
        continue;
      }
      const backoff = NOTICE_BACKOFF_MS[notice.attempts - 1];
      if (result.kind === "retry" && backoff !== undefined) {
        const nextAttemptAt = now + Math.max(backoff, result.waitMs ?? 0);
        if (nextAttemptAt < notice._creationTime + NOTICE_TTL_MS) {
          await ctx.db.patch(noticeId, { claimed: undefined, nextAttemptAt });
          await recordOutcome(ctx, webhook, result);
          continue;
        }
      }
      await ctx.db.delete(noticeId);
      await recordOutcome(
        ctx,
        webhook,
        result.kind === "retry"
          ? {
              ...result,
              error: `${result.error} Flint stopped trying to send that message.`,
            }
          : result,
      );
    }
    return await nextDue(ctx, conversationId);
  },
});

/** Records how "Send a test" went. */
export const settleTest = mutation({
  args: {
    internalKey: v.string(),
    ownerId: v.string(),
    id: v.id("chatWebhooks"),
    outcome,
  },
  handler: async (ctx, { internalKey, ownerId, id, outcome: result }) => {
    validateInternalKey(internalKey);
    const webhook = await ctx.db.get(id);
    if (webhook?.ownerId === ownerId) await recordOutcome(ctx, webhook, result);
  },
});

export type PublicChatWebhook = ReturnType<typeof toPublic>;
