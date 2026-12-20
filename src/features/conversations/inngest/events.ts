import { eventType, staticSchema } from "inngest";

import type { Id } from "../../../../convex/_generated/dataModel";

/** A user message was saved; generate the assistant reply `messageId`. */
export const messageSent = eventType("message/sent", {
  schema: staticSchema<{
    messageId: Id<"messages">;
    /** Only this run may write to the reply; a retry issues a new one. */
    runId: string;
    conversationId: Id<"conversations">;
    projectId: Id<"projects">;
    userId: string;
    modelRef?: string;
  }>(),
});

/** Stops the running reply `messageId`. */
export const messageCancelled = eventType("message/cancel", {
  schema: staticSchema<{ messageId: Id<"messages"> }>(),
});
