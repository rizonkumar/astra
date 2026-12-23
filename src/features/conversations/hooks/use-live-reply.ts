import { useQuery } from "convex/react";
import { useMemo } from "react";

import { api } from "../../../../convex/_generated/api";
import { withLiveText } from "../lib/live-reply";
import type { Message } from "../types";

/**
 * A reply with the text it is streaming. That text is on a row of its own
 * until the run settles, so only the turn that shows it renders as it grows.
 */
export const useLiveReply = (message: Message): Message => {
  const live = useQuery(
    api.conversations.liveReply,
    message.status === "processing" ? { messageId: message._id } : "skip",
  );
  return useMemo(() => withLiveText(message, live), [message, live]);
};
