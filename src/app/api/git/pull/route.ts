import { NextResponse } from "next/server";
import { z } from "zod";

import {
  requireConnectedProject,
  resolveReadAccess,
} from "@/features/source-control/server/github";
import {
  projectIdSchema,
  syncIdSchema,
} from "@/features/source-control/server/request";
import { startSync } from "@/features/source-control/server/start-sync";
import { sharedRateLimiter } from "@/lib/api/rate-limit";
import { handleRoute, parseBody, requireUserId } from "@/lib/api/route";

const limit = sharedRateLimiter("write");

const bodySchema = z.object({
  projectId: projectIdSchema,
  syncId: syncIdSchema,
});

/** Queues a pull of the connected branch into the project. */
export const POST = handleRoute("git/pull", async (request: Request) => {
  const userId = await requireUserId();
  await limit(userId);
  const { projectId, syncId } = await parseBody(request, bodySchema);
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
    syncId,
  });
  return NextResponse.json({ ok: true });
});
