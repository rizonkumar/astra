import { NextResponse } from "next/server";
import { z } from "zod";

import {
  pullFeedbackPrompt,
  readPullFeedback,
} from "@/features/branches/server/pull-feedback";
import { parseSearchParams } from "@/features/source-control/server/request";
import {
  createRateLimiter,
  RATE_LIMITS,
  sharedRateLimiter,
} from "@/lib/api/rate-limit";
import { handleRoute, parseBody, requireUserId } from "@/lib/api/route";

import type { Id } from "../../../../../../convex/_generated/dataModel";

const limitReads = createRateLimiter(RATE_LIMITS.read);
const limitPrompts = sharedRateLimiter("write");

const branchIdSchema = z.string().min(1).max(64);

/** Checks and open comments of a thread branch's pull request. */
export const GET = handleRoute(
  "branches/pull-request/feedback",
  async (request: Request) => {
    const userId = await requireUserId();
    limitReads(userId);
    const { branchId } = parseSearchParams(
      request,
      z.object({ branchId: branchIdSchema }),
    );
    return NextResponse.json(
      await readPullFeedback(userId, branchId as Id<"branches">),
    );
  },
);

/** Writes the message that asks the agent to fix the picked ones. */
export const POST = handleRoute(
  "branches/pull-request/feedback",
  async (request: Request) => {
    const userId = await requireUserId();
    await limitPrompts(userId);
    const { branchId, ids } = await parseBody(
      request,
      z.object({
        branchId: branchIdSchema,
        ids: z.array(z.string().min(1).max(200)).min(1).max(200),
      }),
    );
    return NextResponse.json({
      prompt: await pullFeedbackPrompt(userId, branchId as Id<"branches">, ids),
    });
  },
);
