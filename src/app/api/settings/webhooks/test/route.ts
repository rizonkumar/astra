import { NextResponse } from "next/server";
import { z } from "zod";

import { sendToWebhook } from "@/features/notifications/server/chat-webhooks";
import { sharedRateLimiter } from "@/lib/api/rate-limit";
import {
  handleRoute,
  HttpError,
  parseBody,
  requireUserId,
} from "@/lib/api/route";
import { convex, getInternalKey } from "@/lib/convex-server";

import { api } from "../../../../../../convex/_generated/api";
import type { Id } from "../../../../../../convex/_generated/dataModel";

const bodySchema = z.object({ id: z.string().min(1) });

const limit = sharedRateLimiter("secret");

/** "Send a test": posts one message now, once, and says how it went. */
export const POST = handleRoute(
  "settings/webhooks/test",
  async (request: Request) => {
    const userId = await requireUserId();
    await limit(userId);
    const body = await parseBody(request, bodySchema);
    const id = body.id as Id<"chatWebhooks">;
    const who = { internalKey: getInternalKey(), ownerId: userId, id };

    const [webhook] = await convex.query(api.chatWebhooks.getForServer, who);
    if (!webhook) throw new HttpError(404, "That webhook no longer exists.");
    const outcome = await sendToWebhook(webhook.encryptedUrl, {
      status: "Test",
      title:
        "Flint can post here. You'll hear about your runs in this channel.",
    });
    await convex.mutation(api.chatWebhooks.settleTest, { ...who, outcome });
    return NextResponse.json(
      outcome.kind === "sent"
        ? { ok: true }
        : { ok: false, error: outcome.error },
    );
  },
);
