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

/** Stops one run of the reply `messageId`; a retry's newer run goes on. */
export const messageCancelled = eventType("message/cancel", {
  schema: staticSchema<{ messageId: Id<"messages">; runId?: string }>(),
});

/** The user answered (or skipped) the questions a waiting run asked. */
export const questionsAnswered = eventType("message/questions-answered", {
  schema: staticSchema<{
    messageId: Id<"messages">;
    /** The run that asked; a late answer for an earlier run must not match. */
    runId: string;
    answers: (string | null)[];
  }>(),
});

/** The browser finished command `commandId` for a waiting agent run. */
export const commandCompleted = eventType("command/completed", {
  schema: staticSchema<{
    commandId: Id<"commands">;
    status: "completed" | "failed";
    exitCode: number;
    output: string;
    imageId?: Id<"_storage">;
  }>(),
});

/** A thread may have a queued message to send: its reply ended, or one was added. */
export const queueReady = eventType("queue/ready", {
  schema: staticSchema<{ conversationId: Id<"conversations"> }>(),
});
