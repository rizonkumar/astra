import { NextResponse } from "next/server";
import { z } from "zod";

import {
  openPullRequest,
  refreshPullRequest,
} from "@/features/branches/server/pull-request";
import { createRateLimiter, RATE_LIMITS } from "@/lib/api/rate-limit";
import { handleRoute, parseBody, requireUserId } from "@/lib/api/route";

import type { Id } from "../../../../../convex/_generated/dataModel";

const limit = createRateLimiter(RATE_LIMITS.write);

const bodySchema = z.object({
  branchId: z.string().min(1),
  /** Only read the pull request's state from GitHub. */
  refresh: z.boolean().optional(),
});

/** Pushes a thread branch to GitHub and opens a pull request (or refreshes its state). */
export const POST = handleRoute(
  "branches/pull-request",
  async (request: Request) => {
    const userId = await requireUserId();
    limit(userId);
    const body = await parseBody(request, bodySchema);
    const branchId = body.branchId as Id<"branches">;
    const pr = body.refresh
      ? await refreshPullRequest(userId, branchId)
      : await openPullRequest(userId, branchId);
    return NextResponse.json(pr ?? {});
  },
);
