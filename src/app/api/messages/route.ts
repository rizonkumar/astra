import { NextResponse } from "next/server";
import { z } from "zod";

import {
  MAX_CONTEXT_PATHS,
  MAX_CONTEXT_SNIPPETS,
  MAX_SNIPPET_CHARS,
} from "@/features/conversations/constants";
import { requireConversation } from "@/features/conversations/server/agent-runs";
import { requireBudget } from "@/features/usage/server/budget";
import { resolveModel } from "@/lib/ai";
import { sharedRateLimiter } from "@/lib/api/rate-limit";
import { dispatchAgentRunOrFail } from "@/lib/api/dispatch";
import { handleRoute, parseBody, requireUserId } from "@/lib/api/route";
import { convex, getInternalKey } from "@/lib/convex-server";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import {
  ATTACHMENT_MIME_TYPES,
  MAX_ATTACHMENT_BYTES,
  MAX_ATTACHMENT_NAME_LENGTH,
  MAX_ATTACHMENTS,
} from "../../../../convex/lib/attachments";

const limit = sharedRateLimiter("run");

const pathSchema = z.string().trim().min(1).max(500);
const lineSchema = z.number().int().min(1);
const convexIdSchema = z.string().min(1).max(64);

const contextSchema = z.object({
  paths: z.array(pathSchema).max(MAX_CONTEXT_PATHS).default([]),
  snippets: z
    .array(
      z
        .object({
          path: pathSchema,
          fromLine: lineSchema,
          toLine: lineSchema,
          code: z.string().max(MAX_SNIPPET_CHARS),
        })
        .refine((snippet) => snippet.toLine >= snippet.fromLine, {
          message: "toLine must not be before fromLine",
          path: ["toLine"],
        }),
    )
    .max(MAX_CONTEXT_SNIPPETS)
    .default([]),
});

const attachmentSchema = z.object({
  storageId: convexIdSchema,
  mimeType: z.enum(ATTACHMENT_MIME_TYPES),
  name: z.string().trim().min(1).max(MAX_ATTACHMENT_NAME_LENGTH),
  size: z.number().int().positive().max(MAX_ATTACHMENT_BYTES),
});

const bodySchema = z
  .object({
    conversationId: convexIdSchema,
    message: z.string().trim().max(20_000),
    modelRef: z.string().min(1).optional(),
    /** "ask" and "plan" restrict the agent to read-only tools. */
    mode: z.enum(["ask", "agent", "plan"]).default("agent"),
    /** A Plan-mode reply whose plan this Agent run builds. */
    buildsPlan: convexIdSchema.optional(),
    context: contextSchema.optional(),
    /** Images uploaded via `conversations.generateAttachmentUploadUrl`; Convex verifies each blob. */
    attachments: z.array(attachmentSchema).max(MAX_ATTACHMENTS).default([]),
  })
  .refine((body) => body.message || body.attachments.length > 0, {
    message: "Message cannot be empty",
    path: ["message"],
  });

/** Saves the user's message and starts the agent on a reply. */
export const POST = handleRoute("messages", async (request: Request) => {
  const userId = await requireUserId();
  await limit(userId);
  const body = await parseBody(request, bodySchema);
  const conversationId = body.conversationId as Id<"conversations">;

  await requireConversation(userId, conversationId);
  await requireBudget(userId, body.modelRef);
  // Fails here, before anything is saved, when there is no key for the model.
  await resolveModel({ userId, purpose: "chat", modelRef: body.modelRef });

  const { assistantMessageId, projectId, cancelledRuns, runId } =
    await convex.mutation(api.system.startExchange, {
      internalKey: getInternalKey(),
      conversationId,
      userId,
      content: body.message,
      mode: body.mode,
      context:
        body.context &&
        (body.context.paths.length > 0 || body.context.snippets.length > 0)
          ? {
              paths: [...new Set(body.context.paths)],
              snippets: body.context.snippets,
            }
          : undefined,
      attachments: body.attachments.map((attachment) => ({
        ...attachment,
        storageId: attachment.storageId as Id<"_storage">,
      })),
      buildsPlan: body.buildsPlan as Id<"messages"> | undefined,
    });

  await dispatchAgentRunOrFail({
    messageId: assistantMessageId,
    runId,
    conversationId,
    projectId,
    userId,
    modelRef: body.modelRef,
    cancelledRuns,
  });

  return NextResponse.json({ messageId: assistantMessageId });
});
