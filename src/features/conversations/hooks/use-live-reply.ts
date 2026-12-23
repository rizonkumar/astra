import { useQuery } from "convex/react";
import { useMemo } from "react";

import { api } from "../../../../convex/_generated/api";
import { withLiveText } from "../lib/live-reply";
import type { Message } from "../types";

/**
 * A reply with the text it is streaming, and the model it waits for when that
 * doesn't answer. The text is on a row of its own until the run settles, so
 * only the turn that shows it renders as it grows.
 */
export const useLiveReply = (message: Message) => {
  const live = useQuery(
    api.conversations.liveReply,
    message.status === "processing" ? { messageId: message._id } : "skip",
  );
  const shown = useMemo(() => withLiveText(message, live), [message, live]);
  const running = message.status === "processing";
  return { message: shown, retrying: running ? live?.retrying : undefined };
};
