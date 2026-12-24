import "server-only";

import { z } from "zod";

import {
  ATTACHMENT_MIME_TYPES,
  MAX_ATTACHMENT_NAME_LENGTH,
  MAX_ATTACHMENTS,
  maxAttachmentBytes,
} from "../../../../convex/lib/attachments";
import type { Id } from "../../../../convex/_generated/dataModel";
import {
  MAX_CONTEXT_PATHS,
  MAX_CONTEXT_SNIPPETS,
  MAX_SNIPPET_CHARS,
} from "../constants";

const pathSchema = z.string().trim().min(1).max(500);
/** 0 for text that isn't part of a file, such as a command's output. */
const lineSchema = z.number().int().min(0);
export const convexIdSchema = z.string().min(1).max(64);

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

const attachmentSchema = z
  .object({
    storageId: convexIdSchema,
    mimeType: z.enum(ATTACHMENT_MIME_TYPES),
    name: z.string().trim().min(1).max(MAX_ATTACHMENT_NAME_LENGTH),
    size: z.number().int().positive(),
  })
  .refine((file) => file.size <= maxAttachmentBytes(file.mimeType), {
    message: "That file is too large",
    path: ["size"],
  });

/** One message as the composer sends it, now or from the queue. */
export const messageBody = {
  conversationId: convexIdSchema,
  message: z.string().trim().max(20_000),
  modelRef: z.string().min(1).optional(),
  /** "ask" and "plan" restrict the agent to read-only tools. */
  mode: z.enum(["ask", "agent", "plan"]).default("agent"),
  context: contextSchema.optional(),
  /** Files uploaded via `conversations.generateAttachmentUploadUrl`; Convex verifies each blob. */
  attachments: z.array(attachmentSchema).max(MAX_ATTACHMENTS).default([]),
};

/** The sender's earlier prompt a message is an edited version of. */
export const reuseSchema = z.object({
  messageId: convexIdSchema,
  /** Its files that stay. */
  storageIds: z.array(convexIdSchema).max(MAX_ATTACHMENTS).default([]),
});

export const hasContent = (body: {
  message: string;
  attachments: unknown[];
  reuse?: { storageIds: unknown[] };
}) =>
  Boolean(body.message) ||
  body.attachments.length > 0 ||
  Boolean(body.reuse?.storageIds.length);

export const emptyMessage = {
  message: "Message cannot be empty",
  path: ["message"],
};

/** The context and files as Convex takes them; no empty context. */
export const toExchangeFields = ({
  context,
  attachments,
}: {
  context?: z.infer<typeof contextSchema>;
  attachments: z.infer<typeof attachmentSchema>[];
}) => ({
  context:
    context && (context.paths.length > 0 || context.snippets.length > 0)
      ? {
          paths: [...new Set(context.paths)],
          snippets: context.snippets,
        }
      : undefined,
  attachments: attachments.map((attachment) => ({
    ...attachment,
    storageId: attachment.storageId as Id<"_storage">,
  })),
});
