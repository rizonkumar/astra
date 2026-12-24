import { NextResponse } from "next/server";
import { z } from "zod";

import { firstLines } from "@/features/code-search/lib/combine";
import type { MeaningResult } from "@/features/code-search/lib/client";
import {
  MAX_QUESTION_CHARS,
  searchByMeaning,
} from "@/features/code-search/server/search";
import { projectIdSchema } from "@/features/source-control/server/request";
import { sharedRateLimiter } from "@/lib/api/rate-limit";
import { handleRoute, parseBody, requireUserId } from "@/lib/api/route";

import type { Id } from "../../../../../convex/_generated/dataModel";

/** A local model that isn't loaded yet can take a while to answer. */
export const maxDuration = 120;

const SNIPPET_LINES = 4;

const bodySchema = z.object({
  projectId: projectIdSchema,
  question: z.string().trim().min(1).max(MAX_QUESTION_CHARS),
  branchId: z
    .string()
    .min(1)
    .transform((value) => value as Id<"branches">)
    .optional(),
});

const limit = sharedRateLimiter("run");

/** Finds code by meaning, for anyone in the project. */
export const POST = handleRoute(
  "code-search/query",
  async (request: Request) => {
    const userId = await requireUserId();
    await limit(userId);
    const body = await parseBody(request, bodySchema);
    const hits = await searchByMeaning({
      ...body,
      userId,
      signal: request.signal,
    });
    const results: MeaningResult[] = hits.map(
      ({ fileId, path, startLine, endLine, text, score, closeness }) => ({
        fileId,
        path,
        startLine,
        endLine,
        score,
        closeness,
        ...firstLines(text, SNIPPET_LINES),
      }),
    );
    return NextResponse.json({ results });
  },
);
