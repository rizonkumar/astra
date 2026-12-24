import { NextResponse } from "next/server";
import { z } from "zod";

import {
  requireConnectedProject,
  requireUserOctokit,
} from "@/features/source-control/server/github";
import {
  pathsSchema,
  projectIdSchema,
  syncIdSchema,
} from "@/features/source-control/server/request";
import { startSync } from "@/features/source-control/server/start-sync";
import { sharedRateLimiter } from "@/lib/api/rate-limit";
import { handleRoute, parseBody, requireUserId } from "@/lib/api/route";

const limit = sharedRateLimiter("write");

const bodySchema = z.object({
  projectId: projectIdSchema,
  message: z.string().trim().min(1, "Write a commit message").max(5000),
  paths: pathsSchema,
  syncId: syncIdSchema,
});

/** Queues a commit of the staged paths and a push to the connected branch. */
export const POST = handleRoute("git/push", async (request: Request) => {
  const userId = await requireUserId();
  await limit(userId);
  const { projectId, message, paths, syncId } = await parseBody(
    request,
    bodySchema,
  );
  await requireConnectedProject(projectId, userId);
  await requireUserOctokit(userId);
  await startSync({
    projectId,
    userId,
    operation: { kind: "push", message, paths },
    syncId,
  });
  return NextResponse.json({ ok: true });
});
