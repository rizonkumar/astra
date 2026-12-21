import { NextResponse } from "next/server";
import { z } from "zod";

import {
  requireConnectedProject,
  withGithub,
} from "@/features/source-control/server/github";
import { readBlob, toFileData } from "@/features/source-control/server/repo";
import {
  pathsSchema,
  projectIdSchema,
} from "@/features/source-control/server/request";
import { requireReadOctokit } from "@/lib/api/github";
import { createRateLimiter, RATE_LIMITS } from "@/lib/api/rate-limit";
import {
  handleRoute,
  HttpError,
  parseBody,
  requireUserId,
} from "@/lib/api/route";
import { convex, getInternalKey } from "@/lib/convex-server";

import { api } from "../../../../../convex/_generated/api";

const limit = createRateLimiter(RATE_LIMITS.write);

const bodySchema = z.object({
  projectId: projectIdSchema,
  paths: pathsSchema.max(200),
});

const RESTORES_PER_CALL = 20;

/**
 * Restores paths to their synced version: changed and deleted files get the
 * repository text back, added files are deleted. Also "Take theirs" for conflicts.
 */
export const POST = handleRoute("git/discard", async (request: Request) => {
  const userId = await requireUserId();
  limit(userId);
  const { projectId, paths } = await parseBody(request, bodySchema);
  const { git } = await requireConnectedProject(projectId, userId);
  if (git.sync?.state === "running") {
    throw new HttpError(409, "Wait for the current sync to finish.");
  }
  const internalKey = getInternalKey();
  const target = { owner: git.owner, repo: git.repo };
  const { octokit } = await requireReadOctokit(
    userId,
    target,
    "Connect GitHub to discard changes.",
  );

  const context = await convex.action(api.git.getSyncContext, {
    internalKey,
    projectId,
  });
  const requested = new Set(paths);
  const changes = (context?.changes ?? []).filter((change) =>
    requested.has(change.path),
  );

  for (let index = 0; index < changes.length; index += RESTORES_PER_CALL) {
    const entries = await withGithub(() =>
      Promise.all(
        changes
          .slice(index, index + RESTORES_PER_CALL)
          .map(async ({ path, baseSha }) =>
            baseSha
              ? {
                  path,
                  sha: baseSha,
                  ...(await toFileData(
                    await readBlob(octokit, target, baseSha),
                  )),
                }
              : { path, deleted: true as const },
          ),
      ),
    );
    await convex.mutation(api.git.applyRemote, {
      internalKey,
      projectId,
      entries,
      force: true,
    });
  }
  return NextResponse.json({ discarded: changes.length });
});
