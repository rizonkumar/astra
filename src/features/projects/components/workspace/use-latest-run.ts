import { useQuery } from "convex/react";
import { useMemo } from "react";

import { api } from "../../../../../convex/_generated/api";
import type { Id } from "../../../../../convex/_generated/dataModel";
import { totalUsage } from "@/features/conversations/lib/usage";

const LATEST = { numItems: 1, cursor: null };
/** The newest reply is at most one user message away from the end. */
const RECENT_MESSAGES = { numItems: 2, cursor: null };

const EMPTY = new Set<string>();

/**
 * The agent's latest reply in the project's most recent thread: its token
 * usage, and the files that run changed (paths only, never contents).
 */
export const useLatestRun = (projectId: Id<"projects">) => {
  const threads = useQuery(api.conversations.listByProject, {
    projectId,
    paginationOpts: LATEST,
  });
  const conversationId = threads?.page[0]?._id;
  const messages = useQuery(
    api.conversations.listMessages,
    conversationId
      ? { conversationId, paginationOpts: RECENT_MESSAGES }
      : "skip",
  );
  const reply = messages?.page.find((message) => message.role === "assistant");
  const changes = useQuery(
    api.checkpoints.listByMessage,
    reply ? { messageId: reply._id } : "skip",
  );

  const changedPaths = useMemo(
    () =>
      changes
        ? new Set(
            changes.files
              .filter((file) => file.kind !== "deleted")
              .map((file) => file.path),
          )
        : EMPTY,
    [changes],
  );

  return {
    usage: reply && totalUsage(reply),
    running: reply?.status === "processing",
    changedPaths,
    changedCount: changes?.files.length ?? 0,
  };
};
