"use client";

import { useQuery } from "convex/react";
import { toast } from "sonner";

import { errorText } from "@/lib/error-text";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import type { ComposerSubmission } from "../types";
import { postJson } from "./use-agent-actions";

const URL = "/api/messages/queue";

/** A message waiting for the running reply to finish. */
export interface QueuedMessage {
  _id: Id<"queuedMessages">;
  content: string;
  /** How many files go with it. */
  attachments: number;
  /** The send was refused; it waits until retried or removed. */
  failed: boolean;
  error: string | null;
}

const NO_MESSAGES: QueuedMessage[] = [];

/** Runs a change, saying why when it couldn't be made. */
const attempt = async (change: () => Promise<{ found?: boolean }>) => {
  try {
    const { found } = await change();
    if (found === false) toast("That message has already been sent");
    return true;
  } catch (error) {
    toast.error(errorText(error));
    return false;
  }
};

/**
 * Messages typed while a reply runs. The server holds them and sends them one
 * at a time as replies end, also after a reload or with the tab closed.
 */
export const useMessageQueue = (threadId: Id<"conversations"> | null) => {
  const queue = useQuery(
    api.queue.list,
    threadId ? { conversationId: threadId } : "skip",
  );
  const update = (
    id: Id<"queuedMessages">,
    action: "edit" | "retry" | "hold" | "release",
    content?: string,
  ) => attempt(() => postJson(URL, { id, action, content }, "PATCH"));

  return {
    queue: queue ?? NO_MESSAGES,
    enqueue: (
      { text, mode, context, attachments }: ComposerSubmission,
      modelRef: () => Promise<string | undefined>,
    ) =>
      attempt(async () =>
        postJson(URL, {
          conversationId: threadId,
          message: text,
          modelRef: await modelRef(),
          mode,
          context,
          attachments,
        }),
      ),
    edit: (id: Id<"queuedMessages">, content: string) =>
      update(id, "edit", content),
    /** Keeps it from going out while it is being edited, or lets it go. */
    hold: (id: Id<"queuedMessages">, held: boolean) =>
      void update(id, held ? "hold" : "release"),
    retry: (id: Id<"queuedMessages">) => void update(id, "retry"),
    remove: (id: Id<"queuedMessages">) =>
      void attempt(() => postJson(URL, { id }, "DELETE")),
  };
};
