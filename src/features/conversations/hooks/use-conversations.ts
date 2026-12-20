import { useMutation, useQuery } from "convex/react";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";

export const useConversations = (projectId: Id<"projects">) =>
  useQuery(api.conversations.getByProject, { projectId });

export const useMessages = (conversationId: Id<"conversations"> | null) =>
  useQuery(
    api.conversations.getMessages,
    conversationId ? { conversationId } : "skip",
  );

export const useCreateConversation = () =>
  useMutation(api.conversations.create);

export const useRemoveConversation = () =>
  useMutation(api.conversations.remove);
