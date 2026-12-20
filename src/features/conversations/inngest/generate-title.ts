import "server-only";

import { generateText } from "ai";

import { inngest } from "@/inngest/client";
import { resolveModel } from "@/lib/ai";
import { convex, getInternalKey } from "@/lib/convex-server";

import { api } from "../../../../convex/_generated/api";
import { DEFAULT_CONVERSATION_TITLE } from "../constants";
import { messageSent } from "./events";
import { TITLE_SYSTEM_PROMPT } from "./prompts";

const HISTORY_MESSAGES = 12;

const cleanTitle = (text: string) =>
  text
    .trim()
    .split("\n")[0]
    .replace(/^["'`*#\s]+|["'`*.\s]+$/g, "");

/**
 * Names a new thread from its first message. Runs beside `process-message`
 * on the same event, so the reply never waits on the title.
 */
export const generateTitle = inngest.createFunction(
  { id: "generate-conversation-title", triggers: messageSent, retries: 0 },
  async ({ event, step }) => {
    const { messageId, conversationId, userId, modelRef } = event.data;
    const internalKey = getInternalKey();

    await step.run("generate-title", async () => {
      try {
        const [found, history] = await Promise.all([
          convex.query(api.system.getConversation, {
            internalKey,
            conversationId,
          }),
          convex.query(api.system.getRecentMessages, {
            internalKey,
            conversationId,
            beforeMessageId: messageId,
            limit: HISTORY_MESSAGES,
          }),
        ]);
        if (found?.conversation.title !== DEFAULT_CONVERSATION_TITLE) return;
        const prompt = history.findLast(
          (message) => message.role === "user" && message.content.trim(),
        )?.content;
        if (!prompt) return;

        const { model } = await resolveModel({
          userId,
          purpose: "chat",
          modelRef,
        });
        const { text } = await generateText({
          model,
          instructions: TITLE_SYSTEM_PROMPT,
          prompt: prompt.slice(0, 2_000),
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
        console.warn("[generate-title] title generation failed", error);
      }
    });
  },
);
