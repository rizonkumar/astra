import { NextResponse } from "next/server";
import { z } from "zod";

import { parseWebhookUrl } from "@/features/notifications/lib/webhook-url";
import { webhookFingerprint } from "@/features/notifications/server/chat-webhooks";
import { keyHint } from "@/lib/ai/model-ref";
import {
  createRateLimiter,
  RATE_LIMITS,
  sharedRateLimiter,
} from "@/lib/api/rate-limit";
import {
  handleRoute,
  HttpError,
  parseBody,
  requireUserId,
} from "@/lib/api/route";
import { convex, getInternalKey } from "@/lib/convex-server";
import { encryptSecret, isEncryptionConfigured } from "@/lib/crypto";
import { publicSiteUrl } from "@/lib/site-url";

import { api } from "../../../../../convex/_generated/api";
import type { Id } from "../../../../../convex/_generated/dataModel";
import { MAX_WEBHOOK_NAME } from "../../../../../convex/lib/chatWebhooks";

const bodySchema = z.object({
  /** The webhook to change; unset to add one. */
  id: z.string().min(1).optional(),
  name: z.string().trim().max(MAX_WEBHOOK_NAME).default(""),
  /** Unset keeps the saved address. */
  url: z.string().max(1000).optional(),
});

const limitReads = createRateLimiter(RATE_LIMITS.read);
const limit = sharedRateLimiter("secret");

/** What this server can do, for the settings: nothing about the user. */
export const GET = handleRoute("settings/webhooks", async () => {
  limitReads(await requireUserId());
  return NextResponse.json({
    canStore: isEncryptionConfigured(),
    hasLinks: publicSiteUrl() !== null,
  });
});

/**
 * Adds a Slack or Discord webhook or changes one. The address is stored
 * encrypted, and never logged or sent back.
 */
export const POST = handleRoute(
  "settings/webhooks",
  async (request: Request) => {
    const userId = await requireUserId();
    await limit(userId);
    const { id, name, url } = await parseBody(request, bodySchema);

    let address;
    if (url !== undefined) {
      if (!isEncryptionConfigured()) {
        throw new HttpError(
          503,
          "Saving webhooks is disabled: the server has no FLINT_ENCRYPTION_KEY configured.",
        );
      }
      const webhook = parseWebhookUrl(url);
      if (!webhook) {
        throw new HttpError(
          400,
          "That isn't an incoming webhook of Slack or Discord. Copy the whole address, starting with https://hooks.slack.com/services/ or https://discord.com/api/webhooks/.",
        );
      }
      address = {
        service: webhook.service,
        encryptedUrl: encryptSecret(webhook.url),
        hint: keyHint(webhook.url),
        fingerprint: webhookFingerprint(webhook.url),
      };
    }
    const saved = await convex.mutation(api.chatWebhooks.saveForServer, {
      internalKey: getInternalKey(),
      ownerId: userId,
      ...(id && { id: id as Id<"chatWebhooks"> }),
      name,
      ...(address && { address }),
    });
    return NextResponse.json({ id: saved });
  },
);
