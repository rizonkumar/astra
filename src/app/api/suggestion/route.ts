import { generateText } from "ai";
import { NextResponse } from "next/server";
import { z } from "zod";

import {
  SUGGESTION_SYSTEM,
  buildSuggestionPrompt,
  resolveModel,
  stripCodeFences,
  toAiHttpError,
} from "@/lib/ai";
import { createRateLimiter } from "@/lib/api/rate-limit";
import { handleRoute, parseBody, requireUserId } from "@/lib/api/route";

const MAX_FILE_CHARS = 2_000_000;

const bodySchema = z.object({
  fileName: z.string().max(512),
  code: z
    .string()
    .min(1, "Code is required")
    .max(MAX_FILE_CHARS, "File is too large"),
  currentLine: z.string().max(20_000),
  previousLines: z.string().max(200_000).default(""),
  textBeforeCursor: z.string().max(20_000),
  textAfterCursor: z.string().max(20_000),
  nextLines: z.string().max(200_000).default(""),
  lineNumber: z.number().int().min(1),
  /** Optional "<provider>:<model>" override; defaults to the user's autocomplete model. */
  model: z.string().max(200).optional(),
});

const limit = createRateLimiter({ limit: 60, windowMs: 60_000 });

export const POST = handleRoute("suggestion", async (request: Request) => {
  const userId = await requireUserId();
  limit(userId);
  const { model: modelRef, ...input } = await parseBody(request, bodySchema);

  const { model, provider } = await resolveModel({
    userId,
    purpose: "completion",
    modelRef,
  });

  try {
    const { text } = await generateText({
      model,
      system: SUGGESTION_SYSTEM,
      prompt: buildSuggestionPrompt(input),
      maxOutputTokens: 256,
      temperature: 0.2,
      maxRetries: 0,
      timeout: 15_000,
      abortSignal: request.signal,
    });
    return NextResponse.json({ suggestion: stripCodeFences(text) });
  } catch (error) {
    throw toAiHttpError(error, provider);
  }
});
