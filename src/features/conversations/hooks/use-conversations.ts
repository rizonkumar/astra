import { useMutation, usePaginatedQuery, useQuery } from "convex/react";
import { useMemo, useState } from "react";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { shareMessages } from "../lib/share-messages";
import type { Message } from "../types";

const THREAD_PAGE = 20;
const MESSAGE_PAGE = 30;

/** A project's threads, newest activity first, loaded a page at a time. */
export const useProjectThreads = (
  projectId: Id<"projects"> | null,
  pageSize = THREAD_PAGE,
  filter: { unarchived?: boolean } = {},
) =>
  usePaginatedQuery(
    api.conversations.listByProject,
    projectId ? { projectId, ...filter } : "skip",
    { initialNumItems: pageSize },
  );

export const useConversation = (conversationId: Id<"conversations"> | null) =>
  useQuery(
    api.conversations.getById,
    conversationId ? { id: conversationId } : "skip",
  );

/**
 * A thread's messages oldest → newest. Pages load newest first, so
 * `loadEarlier` reaches further back in the history.
 */
export const useThreadMessages = (
  conversationId: Id<"conversations"> | null,
) => {
  const { results, status, loadMore } = usePaginatedQuery(
    api.conversations.listMessages,
    conversationId ? { conversationId } : "skip",
    { initialNumItems: MESSAGE_PAGE },
  );
  const [shown, setShown] = useState<Message[]>([]);
  const messages = useMemo(
    () => shareMessages(shown, [...results].reverse()),
    [results, shown],
  );
  // Kept to compare the next update with; settles after one more render.
  if (messages !== shown) setShown(messages);

  return {
    messages,
    isLoading: conversationId !== null && status === "LoadingFirstPage",
    canLoadEarlier: status === "CanLoadMore",
    loadingEarlier: status === "LoadingMore",
    loadEarlier: () => loadMore(MESSAGE_PAGE),
  };
};

export type ThreadMessages = ReturnType<typeof useThreadMessages>;

export const useCreateConversation = () =>
  useMutation(api.conversations.create);
