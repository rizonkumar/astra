import "server-only";

import { createHmac } from "node:crypto";

import { convex, getInternalKey } from "@/lib/convex-server";
import { decryptSecret } from "@/lib/crypto";
import { publicSiteUrl } from "@/lib/site-url";
import { agentHref } from "@/features/agent/lib/routes";

import { api } from "../../../../convex/_generated/api";
import type { ChatOutcome } from "../../../../convex/chatWebhooks";
import type { Id } from "../../../../convex/_generated/dataModel";
import { RUN_NOTICES } from "../../../../convex/lib/notices";
import type { ChatMessage } from "../lib/chat-message";
import { sendChatMessage } from "./send-chat";

/**
 * Tells two addresses apart without decrypting them. Keyed, so it says
 * nothing to someone who only has the database.
 */
export const webhookFingerprint = (url: string) =>
  createHmac("sha256", process.env.FLINT_ENCRYPTION_KEY ?? "")
    .update(`chat-webhook:${url}`)
    .digest("hex");

/** Decrypts and sends; an address that can't be read is a failed message. */
export const sendToWebhook = async (
  encryptedUrl: string,
  message: ChatMessage,
): Promise<ChatOutcome> => {
  let url: string;
  try {
    url = decryptSecret(encryptedUrl);
  } catch {
    return {
      kind: "failed",
      error: "Flint can't read this webhook's saved address. Add it again.",
    };
  }
  return sendChatMessage(url, message);
};

/** Someone's addresses and the tokens in them, to keep them out of a text. */
export const getChatWebhookSecrets = async (userId: string) => {
  const webhooks = await convex.query(api.chatWebhooks.getForServer, {
    internalKey: getInternalKey(),
    ownerId: userId,
  });
  return webhooks.flatMap(({ encryptedUrl }) => {
    try {
      const url = decryptSecret(encryptedUrl);
      return [url, url.slice(url.lastIndexOf("/") + 1)];
    } catch {
      // Saved with an older key: the others still have to be kept out.
      return [];
    }
  });
};

/**
 * Sends a thread's due notices. Returns when to look again, or null when
 * nothing waits. What it returns is kept by Inngest, so it holds no secret.
 */
export const deliverDueNotices = async (
  conversationId: Id<"conversations">,
): Promise<number | null> => {
  const internalKey = getInternalKey();
  const { notices, nextAt } = await convex.mutation(api.chatWebhooks.claim, {
    internalKey,
    conversationId,
  });
  if (notices.length === 0) return nextAt;
  const site = publicSiteUrl();
  const results = await Promise.all(
    notices.map(async (notice) => ({
      noticeId: notice.noticeId,
      outcome: await sendToWebhook(notice.encryptedUrl, {
        status: RUN_NOTICES[notice.status],
        title: notice.title,
        projectName: notice.projectName,
        link:
          site?.origin &&
          new URL(agentHref(notice.projectId, { thread: conversationId }), site)
            .href,
      }),
    })),
  );
  return await convex.mutation(api.chatWebhooks.settle, {
    internalKey,
    conversationId,
    results,
  });
};
