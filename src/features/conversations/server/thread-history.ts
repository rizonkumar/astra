import "server-only";

import type { FilePart, ModelMessage } from "ai";

import type { Doc } from "../../../../convex/_generated/dataModel";
import {
  describeReplyOutcome,
  formatReplyOutcome,
  formatThreadSummary,
  isUsable,
} from "../lib/thread-memory";
import {
  prependUserText,
  toUserModelMessage,
  type MessageTexts,
} from "./message-images";

/**
 * A thread as model input, starting with a user turn. How a reply ended (it
 * was stopped, it changed these files) goes in front of the next user turn
 * rather than in the reply itself, where models would start copying it.
 */
export const toModelHistory = (
  messages: Doc<"messages">[],
  imageParts: Record<string, FilePart[]>,
  summary?: string,
  texts: MessageTexts = {},
): ModelMessage[] => {
  const usable = messages.filter(isUsable);
  const firstUser = usable.findIndex((m) => m.role === "user");
  if (firstUser === -1) return [];

  const history: ModelMessage[] = [];
  let outcome: string | null = null;
  for (const message of usable.slice(firstUser)) {
    if (message.role === "assistant") {
      outcome = describeReplyOutcome(message);
      if (message.content.trim()) {
        history.push({ role: "assistant", content: message.content });
      }
      continue;
    }
    const turn = toUserModelMessage(
      message,
      imageParts[message._id],
      texts[message._id],
    );
    if (outcome) prependUserText(turn, formatReplyOutcome(outcome));
    outcome = null;
    if (summary && history.length === 0) {
      prependUserText(turn, formatThreadSummary(summary));
    }
    history.push(turn);
  }
  return history;
};
