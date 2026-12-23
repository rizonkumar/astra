import type { Message } from "../types";

/** From `conversations.liveReply`. */
type LiveReply = Partial<Pick<Message, "content" | "reasoning">> | null;

/** `message` with what its run has streamed so far, while it still runs. */
export const withLiveText = (
  message: Message,
  live: LiveReply | undefined,
): Message =>
  live && message.status === "processing"
    ? {
        ...message,
        content: live.content ?? message.content,
        reasoning: live.reasoning ?? message.reasoning,
      }
    : message;
