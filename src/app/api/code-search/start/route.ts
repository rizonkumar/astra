import { NextResponse } from "next/server";
import { z } from "zod";

import {
  embedQuestion,
  resolveEmbedder,
} from "@/features/code-search/server/embed";
import { sendSync } from "@/features/code-search/server/search";
import { requireOwnedProject } from "@/features/source-control/server/github";
import { projectIdSchema } from "@/features/source-control/server/request";
import { requireBudget } from "@/features/usage/server/budget";
import { toAiHttpError } from "@/lib/ai";
import { sharedRateLimiter } from "@/lib/api/rate-limit";
import {
  handleRoute,
  HttpError,
  parseBody,
  requireUserId,
} from "@/lib/api/route";
import { convex, getInternalKey } from "@/lib/convex-server";

import { api } from "../../../../../convex/_generated/api";

/** A local model that isn't loaded yet can take a while to answer. */
export const maxDuration = 120;

const bodySchema = z.object({
  projectId: projectIdSchema,
  model: z.string().min(1).max(200),
  /** Files to expect, for the progress bar. */
  files: z.number().int().min(0).max(1_000_000).optional(),
});

const limit = sharedRateLimiter("write");

/** Turns search by meaning on, or builds the index again with some model. */
export const POST = handleRoute(
  "code-search/start",
  async (request: Request) => {
    const userId = await requireUserId();
    await limit(userId);
    const { projectId, model, files } = await parseBody(request, bodySchema);
    await requireOwnedProject(projectId, userId);
    const embedder = await resolveEmbedder(userId, model);
    await requireBudget(userId, model);
    // One word first: a wrong key shows here, and an index that works stays.
    try {
      await embedQuestion(embedder, "test", request.signal);
    } catch (error) {
      throw toAiHttpError(error, embedder.info.provider, "the list above");
    }
    const indexId = await convex.mutation(api.codeIndex.start, {
      internalKey: getInternalKey(),
      projectId,
      userId,
      modelRef: model,
      dimensions: embedder.info.dimensions,
      total: files,
    });
    if (!indexId) throw new HttpError(404, "Project not found");
    await sendSync(indexId);
    return NextResponse.json({ started: true });
  },
);
