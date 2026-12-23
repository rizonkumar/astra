import { NextResponse } from "next/server";
import { z } from "zod";

import { startSync } from "@/features/code-search/server/search";
import { requireOwnedProject } from "@/features/source-control/server/github";
import { projectIdSchema } from "@/features/source-control/server/request";
import { sharedRateLimiter } from "@/lib/api/rate-limit";
import { handleRoute, parseBody, requireUserId } from "@/lib/api/route";

const bodySchema = z.object({ projectId: projectIdSchema });
const limit = sharedRateLimiter("write");

/** The owner asks for an update now, or to go on after a failure. */
export const POST = handleRoute(
  "code-search/sync",
  async (request: Request) => {
    const userId = await requireUserId();
    await limit(userId);
    const { projectId } = await parseBody(request, bodySchema);
    await requireOwnedProject(projectId, userId);
    return NextResponse.json({
      started: await startSync(projectId, userId, true),
    });
  },
);
