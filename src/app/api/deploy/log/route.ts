import { NextResponse } from "next/server";
import { z } from "zod";

import { saveFailureLog } from "@/features/deploy/server/failure-log";
import { requireOwnedProject } from "@/features/source-control/server/github";
import { sharedRateLimiter } from "@/lib/api/rate-limit";
import {
  HttpError,
  handleRoute,
  parseBody,
  requireUserId,
} from "@/lib/api/route";
import { convex, getInternalKey } from "@/lib/convex-server";

import { api } from "../../../../../convex/_generated/api";
import type { Id } from "../../../../../convex/_generated/dataModel";

/** The host's log has to arrive inside the request. */
export const maxDuration = 60;

const bodySchema = z.object({ deploymentId: z.string().min(1).max(64) });

const limit = sharedRateLimiter("deploy");

/** Reads a failed deploy's build log again: it wasn't kept, or didn't load. */
export const POST = handleRoute("deploy/log", async (request: Request) => {
  const userId = await requireUserId();
  await limit(userId);
  const body = await parseBody(request, bodySchema);
  const internalKey = getInternalKey();
  const id = body.deploymentId as Id<"deployments">;

  const deployment = await convex.query(api.deployments.getForServer, {
    internalKey,
    id,
  });
  if (!deployment) throw new HttpError(404, "Deploy not found");
  await requireOwnedProject(deployment.projectId, userId);
  if (deployment.status !== "error") {
    throw new HttpError(400, "This deploy didn't fail");
  }

  const logState = await saveFailureLog(deployment);
  if (logState !== "ready") {
    await convex.mutation(api.deployments.updateForServer, {
      internalKey,
      id,
      logState,
    });
  }
  return NextResponse.json({ logState });
});
