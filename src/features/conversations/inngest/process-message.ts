import "server-only";

import {
  generateText,
  streamText,
  type ModelMessage,
  type ToolModelMessage,
} from "ai";
import { NonRetriableError } from "inngest";

import { inngest } from "@/inngest/client";
import {
  describeAiError,
  resolveModel,
  toFriendlyAiMessage,
  type ProviderId,
} from "@/lib/ai";
import { convex, getInternalKey } from "@/lib/convex-server";

import { api } from "../../../../convex/_generated/api";
import type { Doc, Id } from "../../../../convex/_generated/dataModel";
import { DEFAULT_CONVERSATION_TITLE } from "../constants";
import { messageCancelled, messageSent } from "./events";
import type { MessageContext } from "../types";
import { getSystemPrompt, TITLE_SYSTEM_PROMPT } from "./prompts";
import {
  executeToolCall,
  getToolDefinitions,
  type AgentToolContext,
} from "./tools";

const MAX_AGENT_STEPS = 20;
const CONTEXT_MESSAGES = 12;
const CONTENT_FLUSH_MS = 300;
const GENERIC_ERROR = "The model request failed. Please try again.";
/** Attached files are capped per file and in total to protect the context window. */
const MAX_CONTEXT_FILE_CHARS = 30_000;
const MAX_CONTEXT_TOTAL_CHARS = 100_000;

/**
 * Converts a model/config failure into an error whose message is safe to show.
 * Config problems (missing key, unknown model) are not retried; rate limits
 * and provider outages are.
 */
const toStepError = (error: unknown, provider?: ProviderId): Error => {
  const described = describeAiError(error, provider);
  if (!described) {
    console.error("[process-message] model call failed", error);
    return new Error(toFriendlyAiMessage(error, provider));
  }
  const retriable = described.status === 429 || described.status >= 500;
  return retriable
    ? new Error(described.message)
    : new NonRetriableError(described.message);
};

const errorMessage = (error: unknown) =>
  error instanceof Error && error.message ? error.message : GENERIC_ERROR;

/** Previous messages as model input, starting with a user turn. */
const toModelHistory = (messages: Doc<"messages">[]): ModelMessage[] => {
  const usable = messages.filter(
    (m) => m.content.trim() && (m.role === "user" || m.status === "completed"),
  );
  const firstUser = usable.findIndex((m) => m.role === "user");
  if (firstUser === -1) return [];

  return usable
    .slice(firstUser)
    .map((m) =>
      m.role === "user"
        ? { role: "user", content: m.content }
        : { role: "assistant", content: m.content },
    );
};

const fence = (path: string, code: string, range?: string) =>
  `<file path="${path}"${range ? ` lines="${range}"` : ""}>\n${code}\n</file>`;

/**
 * Reads the files and snippets attached to the user's message into a block
 * that is prepended to it, so the model starts with what the user pointed at.
 */
const buildContextBlock = async (
  internalKey: string,
  projectId: Id<"projects">,
  context: MessageContext | undefined,
) => {
  if (!context || (!context.paths.length && !context.snippets.length)) {
    return "";
  }

  const files = context.paths.length
    ? await convex.query(api.system.readFiles, {
        internalKey,
        projectId,
        paths: context.paths,
      })
    : [];

  let budget = MAX_CONTEXT_TOTAL_CHARS;
  const take = (text: string) => {
    const limit = Math.min(MAX_CONTEXT_FILE_CHARS, Math.max(budget, 0));
    const clipped =
      text.length > limit
        ? `${text.slice(0, limit)}\n… [truncated ${text.length - limit} characters]`
        : text;
    budget -= clipped.length;
    return clipped;
  };

  const blocks = [
    ...files.map((file) =>
      file.content !== undefined
        ? fence(file.path, take(file.content))
        : `<file path="${file.path}">Error: ${file.error}</file>`,
    ),
    ...context.snippets.map((snippet) =>
      fence(
        snippet.path,
        take(snippet.code),
        snippet.fromLine === snippet.toLine
          ? `${snippet.fromLine}`
          : `${snippet.fromLine}-${snippet.toLine}`,
      ),
    ),
  ];

  return `<attached_context>\nThe user attached these files and selections to their message.\n${blocks.join("\n")}\n</attached_context>\n\n`;
};

const joinText = (parts: string[]) =>
  parts
    .map((part) => part.trim())
    .filter(Boolean)
    .join("\n\n");

const cleanTitle = (text: string) =>
  text
    .trim()
    .split("\n")[0]
    .replace(/^["'`*#\s]+|["'`*.\s]+$/g, "");

export const processMessage = inngest.createFunction(
  {
    id: "process-message",
    triggers: messageSent,
    retries: 2,
    cancelOn: [
      {
        event: messageCancelled,
        if: "async.data.messageId == event.data.messageId",
      },
    ],
    onFailure: async ({ event, error, step }) => {
      const { messageId, runId } = event.data.event.data as {
        messageId: Id<"messages">;
        runId?: string;
      };
      await step.run("mark-failed", () =>
        convex.mutation(api.system.finishMessage, {
          internalKey: getInternalKey(),
          messageId,
          runId,
          status: "failed",
          error: errorMessage(error),
        }),
      );
    },
  },
  async ({ event, step }) => {
    const { messageId, runId, conversationId, projectId, userId, modelRef } =
      event.data;
    const internalKey = getInternalKey();

    const resolve = async () => {
      try {
        return await resolveModel({ userId, purpose: "chat", modelRef });
      } catch (error) {
        throw toStepError(error);
      }
    };

    const context = await step.run("load-context", async () => {
      const [found, reply, history, resolved] = await Promise.all([
        convex.query(api.system.getConversation, {
          internalKey,
          conversationId,
        }),
        convex.query(api.system.getMessage, { internalKey, messageId }),
        convex.query(api.system.getRecentMessages, {
          internalKey,
          conversationId,
          beforeMessageId: messageId,
          limit: CONTEXT_MESSAGES,
        }),
        resolve(),
      ]);
      if (!found) throw new NonRetriableError("Conversation not found.");

      await convex.mutation(api.system.updateMessage, {
        internalKey,
        messageId,
        runId,
        modelId: resolved.modelRef,
      });

      const latestUser = history.findLast((m) => m.role === "user");
      return {
        title: found.conversation.title,
        mode: reply?.message.mode ?? "agent",
        history,
        contextBlock: await buildContextBlock(
          internalKey,
          projectId,
          latestUser?.context,
        ),
      };
    });

    const { mode } = context;
    const toolContext: AgentToolContext = {
      internalKey,
      projectId,
      messageId,
      runId,
      mode,
    };

    const messages = toModelHistory(context.history);
    const latest = messages.findLast((m) => m.role === "user");
    if (!latest || typeof latest.content !== "string") {
      throw new NonRetriableError("There is no message to reply to.");
    }
    const userPrompt = latest.content;
    if (context.contextBlock) {
      latest.content = context.contextBlock + userPrompt;
    }

    if (context.title === DEFAULT_CONVERSATION_TITLE) {
      await step.run("generate-title", async () => {
        try {
          const { model } = await resolve();
          const { text } = await generateText({
            model,
            instructions: TITLE_SYSTEM_PROMPT,
            prompt: userPrompt.slice(0, 2_000),
            maxOutputTokens: 24,
            temperature: 0,
          });
          const title = cleanTitle(text);
          if (title) {
            await convex.mutation(api.system.renameConversation, {
              internalKey,
              conversationId,
              title,
            });
          }
        } catch (error) {
          // A missing title must never fail the reply itself.
          console.warn("[process-message] title generation failed", error);
        }
      });
    }

    const tools = getToolDefinitions(mode);
    const instructions = getSystemPrompt(mode);
    const textParts: string[] = [];

    try {
      for (let turn = 0; turn < MAX_AGENT_STEPS; turn++) {
        // One durable step per model call: a retry or replay never repeats
        // earlier model calls or tool side effects.
        const result = await step.run(`model-turn-${turn}`, async () => {
          const { model, provider } = await resolve();
          const abort = new AbortController();
          const stream = streamText({
            model,
            instructions,
            messages,
            tools,
            abortSignal: abort.signal,
          });

          let text = "";
          let lastFlush = 0;
          let cancelled = false;

          // Streams partial text into the message; stops if it was cancelled.
          const flush = async () => {
            lastFlush = Date.now();
            const running = await convex.mutation(api.system.updateMessage, {
              internalKey,
              messageId,
              runId,
              content: joinText([...textParts, text]),
            });
            if (!running) {
              cancelled = true;
              abort.abort();
            }
          };

          try {
            for await (const part of stream.stream) {
              if (part.type === "error") throw part.error;
              if (part.type !== "text-delta") continue;
              text += part.text;
              if (Date.now() - lastFlush > CONTENT_FLUSH_MS) await flush();
            }
            if (!cancelled) await flush();
            if (cancelled) return { cancelled: true as const };

            // Invalid calls (unknown tool, bad JSON) already carry an error
            // result in `responseMessages`, so only valid ones run; the turn
            // still continues so the model sees those errors.
            const toolCalls = await stream.toolCalls;
            return {
              cancelled: false as const,
              text,
              responseMessages: await stream.responseMessages,
              madeToolCalls: toolCalls.length > 0,
              toolCalls: toolCalls
                .filter((call) => !call.invalid)
                .map(({ toolCallId, toolName, input }) => ({
                  toolCallId,
                  toolName,
                  input: input as unknown,
                })),
            };
          } catch (error) {
            if (cancelled) return { cancelled: true as const };
            throw toStepError(error, provider);
          }
        });

        if (result.cancelled) return { cancelled: true };

        textParts.push(result.text);
        messages.push(...(result.responseMessages as ModelMessage[]));
        if (!result.madeToolCalls) break;

        const toolMessage: ToolModelMessage = { role: "tool", content: [] };
        for (const call of result.toolCalls) {
          const output = await step.run(`tool-${turn}-${call.toolCallId}`, () =>
            executeToolCall(call, toolContext),
          );
          toolMessage.content.push({
            type: "tool-result",
            toolCallId: call.toolCallId,
            toolName: call.toolName,
            output: { type: "text", value: output },
          });
        }
        if (toolMessage.content.length > 0) messages.push(toolMessage);

        if (turn === MAX_AGENT_STEPS - 1) {
          textParts.push(
            `_I paused after ${MAX_AGENT_STEPS} steps. Reply "continue" and I'll pick up where I left off._`,
          );
        }
      }
    } catch (error) {
      await step.run("mark-failed", () =>
        convex.mutation(api.system.finishMessage, {
          internalKey,
          messageId,
          runId,
          status: "failed",
          content: joinText(textParts),
          error: errorMessage(error),
        }),
      );
      return { status: "failed" };
    }

    await step.run("mark-completed", () =>
      convex.mutation(api.system.finishMessage, {
        internalKey,
        messageId,
        runId,
        status: "completed",
        content: joinText(textParts) || "Done.",
      }),
    );
    return { status: "completed" };
  },
);
