import "server-only";

import { suppressTracing } from "@sentry/nextjs";

import { guardedFetch } from "@/lib/net/guarded-fetch";

import type { ChatOutcome } from "../../../../convex/chatWebhooks";
import {
  CHAT_SERVICE_NAMES,
  type ChatService,
} from "../../../../convex/lib/chatWebhooks";
import { chatPayload, type ChatMessage } from "../lib/chat-message";
import { parseWebhookUrl } from "../lib/webhook-url";

const TIMEOUT_MS = 10_000;
/** Read of an error's answer, which only holds a short code. */
const MAX_ANSWER_BYTES = 2000;
/** A 429 without a time to wait. */
const DEFAULT_WAIT_MS = 30_000;

/** The request never got out, so sending it again can't post it twice. */
const NOT_SENT = new Set([
  "EAI_AGAIN",
  "ECONNREFUSED",
  "EHOSTUNREACH",
  "ENETUNREACH",
  "ENOTFOUND",
]);
/** What Slack answers when the webhook itself is of no use any more. */
const SLACK_GONE =
  /^(?:no_service|no_active_hooks|invalid_token|channel_is_archived|channel_not_found|no_team)\b/;

const readStart = async (response: Response) => {
  const reader = response.body?.getReader();
  if (!reader) return "";
  const decoder = new TextDecoder();
  let text = "";
  try {
    while (text.length < MAX_ANSWER_BYTES) {
      const { done, value } = await reader.read();
      if (done) break;
      text += decoder.decode(value, { stream: true });
    }
  } catch {
    // The status says enough.
  } finally {
    void reader.cancel().catch(() => undefined);
  }
  return text.slice(0, MAX_ANSWER_BYTES);
};

/** How long a 429 asks to wait: a header in seconds or, for Discord, JSON. */
const waitOf = (response: Response, answer: string) => {
  let seconds = Number(response.headers.get("retry-after") ?? NaN);
  try {
    const body = JSON.parse(answer) as { retry_after?: unknown } | null;
    if (typeof body?.retry_after === "number") {
      seconds = Math.max(body.retry_after, seconds || 0);
    }
  } catch {
    // Slack answers in plain text.
  }
  return Number.isFinite(seconds) && seconds > 0
    ? Math.ceil(seconds * 1000)
    : DEFAULT_WAIT_MS;
};

const readOutcome = async (
  service: ChatService,
  response: Response,
): Promise<ChatOutcome> => {
  const name = CHAT_SERVICE_NAMES[service];
  if (response.ok) {
    void response.body?.cancel().catch(() => undefined);
    return { kind: "sent" };
  }
  const { status } = response;
  const answer = await readStart(response);
  if (status === 429) {
    return {
      kind: "retry",
      error: `${name} is getting too many messages on this webhook.`,
      waitMs: waitOf(response, answer),
    };
  }
  if (
    status === 404 ||
    status === 410 ||
    (service === "discord" && status === 401) ||
    (service === "slack" && SLACK_GONE.test(answer.trim()))
  ) {
    return {
      kind: "gone",
      error: `${name} says this webhook no longer works: it or its channel was removed. Flint turned it off.`,
    };
  }
  if (status >= 500 || status === 408) {
    return { kind: "retry", error: `${name} had a problem (${status}).` };
  }
  return {
    kind: "failed",
    error:
      status === 403
        ? `${name} doesn't allow this webhook to post there. Ask an admin of the workspace.`
        : `${name} refused the message (${status}).`,
  };
};

const codeOf = (error: unknown) =>
  error instanceof Error && "code" in error ? String(error.code) : "";

/**
 * Posts one message. Never throws, and says nothing about the address: it is
 * a secret, so it stays out of errors, logs and traces.
 */
export const sendChatMessage = async (
  address: string,
  message: ChatMessage,
  post: typeof fetch = guardedFetch,
): Promise<ChatOutcome> => {
  // Checked again: it is what keeps the server from posting elsewhere.
  const webhook = parseWebhookUrl(address);
  if (!webhook) {
    return {
      kind: "failed",
      error: "This webhook's saved address can't be used. Add it again.",
    };
  }
  const { service, url } = webhook;
  const name = CHAT_SERVICE_NAMES[service];
  try {
    const response = await suppressTracing(() =>
      // Without `wait` Discord answers before it knows whether it worked.
      post(service === "discord" ? `${url}?wait=true` : url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(chatPayload(service, message)),
        redirect: "error",
        signal: AbortSignal.timeout(TIMEOUT_MS),
      }),
    );
    return await readOutcome(service, response);
  } catch (error) {
    if (NOT_SENT.has(codeOf(error))) {
      return { kind: "retry", error: `Flint couldn't reach ${name}.` };
    }
    // It may have been posted before the answer got lost.
    return {
      kind: "failed",
      error: `${name} didn't confirm the last message, so it may not have arrived.`,
    };
  }
};
