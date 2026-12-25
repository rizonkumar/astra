import "server-only";

import { generateText } from "ai";

import type { resolveModel } from "@/lib/ai";
import { getContextLimit } from "@/lib/ai/providers";

import type { Doc } from "../../../../convex/_generated/dataModel";
import { MAX_THREAD_SUMMARY_CHARS } from "../../../../convex/lib/runs";
import { cutText } from "../../../../convex/lib/text";
import { THREAD_SUMMARY_SYSTEM_PROMPT } from "../inngest/prompts";
import { summaryPrompt } from "../lib/thread-memory";

/** Room for a reasoning model to think before its 400 words. */
const MAX_SUMMARY_TOKENS = 4_000;

/** Folds `messages` into a thread's summary with the thread's own model. */
export const summarizeThread = async ({
  resolved,
  messages,
  previous,
  abortSignal,
}: {
  resolved: Awaited<ReturnType<typeof resolveModel>>;
  messages: Doc<"messages">[];
  previous?: string;
  abortSignal: AbortSignal;
}) => {
  const { text, usage } = await generateText({
    model: resolved.model,
    providerOptions: resolved.providerOptions,
    instructions: THREAD_SUMMARY_SYSTEM_PROMPT,
    prompt: summaryPrompt(
      messages,
      previous,
      getContextLimit(resolved.modelRef),
    ),
    maxOutputTokens: MAX_SUMMARY_TOKENS,
    abortSignal,
  });
  const summary = cutText(text.trim(), 0, MAX_THREAD_SUMMARY_CHARS);
  if (!summary) throw new Error("The model returned an empty summary.");
  return {
    summary,
    usage: {
      inputTokens: usage.inputTokens ?? 0,
      outputTokens: usage.outputTokens ?? 0,
    },
  };
};
