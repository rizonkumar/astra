import { useQuery } from "convex/react";
import { useMemo } from "react";

import { api } from "../../../../../convex/_generated/api";
import type { Id } from "../../../../../convex/_generated/dataModel";
import { totalUsage } from "@/features/conversations/lib/usage";

const LATEST = { numItems: 1, cursor: null };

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
  const reply = useQuery(
    api.conversations.latestReply,
    conversationId ? { conversationId } : "skip",
  );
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
    loading:
      threads === undefined ||
      (conversationId !== undefined && reply === undefined) ||
      (Boolean(reply) && changes === undefined),
    usage: reply && totalUsage(reply),
    running: reply?.status === "processing",
    changedPaths,
    changedCount: changes?.files.length ?? 0,
  };
};
