import { NextResponse } from "next/server";
import { z } from "zod";

import {
  requireConnectedProject,
  resolveReadAccess,
} from "@/features/source-control/server/github";
import { projectIdSchema } from "@/features/source-control/server/request";
import { startSync } from "@/features/source-control/server/start-sync";
import { createRateLimiter, RATE_LIMITS } from "@/lib/api/rate-limit";
import { handleRoute, parseBody, requireUserId } from "@/lib/api/route";

const limit = createRateLimiter(RATE_LIMITS.write);

const bodySchema = z.object({ projectId: projectIdSchema });

/** Queues a pull of the connected branch into the project. */
export const POST = handleRoute("git/pull", async (request: Request) => {
  const userId = await requireUserId();
  limit(userId);
  const { projectId } = await parseBody(request, bodySchema);
  const { git } = await requireConnectedProject(projectId, userId);
  const access = await resolveReadAccess(userId, {
    owner: git.owner,
    repo: git.repo,
  });
  await startSync({
    projectId,
    userId,
    access,
    operation: { kind: "pull", replace: false, importing: false },
  });
  return NextResponse.json({ ok: true });
});
