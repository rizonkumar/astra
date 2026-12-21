import { generateText } from "ai";
import { NextResponse } from "next/server";
import { z } from "zod";

import {
  QUICK_EDIT_SYSTEM,
  buildQuickEditPrompt,
  resolveModel,
  cleanModelCode,
  toAiHttpError,
} from "@/lib/ai";
import { createRateLimiter } from "@/lib/api/rate-limit";
import { handleRoute, parseBody, requireUserId } from "@/lib/api/route";
import { extractUrls, scrapeUrls } from "@/lib/firecrawl";

const bodySchema = z.object({
  selectedCode: z
    .string()
    .min(1, "Select some code to edit")
    .max(60_000, "Selection is too large"),
  fullCode: z.string().max(2_000_000, "File is too large").optional(),
  instruction: z.string().trim().min(1, "Instruction is required").max(4_000),
  fileName: z.string().max(512).optional(),
  /** Optional "<provider>:<model>" override; defaults to the user's chat model. */
  model: z.string().max(200).optional(),
});

const limit = createRateLimiter({ limit: 20, windowMs: 60_000 });

export const POST = handleRoute("quick-edit", async (request: Request) => {
  const userId = await requireUserId();
  limit(userId);
  const { model: modelRef, ...input } = await parseBody(request, bodySchema);

  const [{ model, provider }, documentation] = await Promise.all([
    resolveModel({ userId, purpose: "chat", modelRef }),
    scrapeUrls(extractUrls(input.instruction), request.signal),
  ]);

  try {
    const { text } = await generateText({
      model,
      system: QUICK_EDIT_SYSTEM,
      prompt: buildQuickEditPrompt({ ...input, documentation }),
      temperature: 0.2,
      maxRetries: 1,
      timeout: 60_000,
      abortSignal: request.signal,
    });
    return NextResponse.json({ editedCode: cleanModelCode(text) });
  } catch (error) {
    throw toAiHttpError(error, provider);
  }
});
