import { NextResponse } from "next/server";
import { z } from "zod";

import { generateCommitMessage } from "@/features/source-control/server/commit-message";
import {
  getOctokit,
  requireConnectedProject,
  resolveReadAccess,
  withGithub,
} from "@/features/source-control/server/github";
import {
  pathsSchema,
  projectIdSchema,
} from "@/features/source-control/server/request";
import { createRateLimiter } from "@/lib/api/rate-limit";
import {
  handleRoute,
  HttpError,
  parseBody,
  requireUserId,
} from "@/lib/api/route";
import { convex, getInternalKey } from "@/lib/convex-server";

import { api } from "../../../../../convex/_generated/api";

const bodySchema = z.object({ projectId: projectIdSchema, paths: pathsSchema });

const limit = createRateLimiter({ limit: 10, windowMs: 60_000 });

/** An AI-written commit message for the staged changes. */
export const POST = handleRoute("git/message", async (request: Request) => {
  const userId = await requireUserId();
  limit(userId);
  const { projectId, paths } = await parseBody(request, bodySchema);
  const { git } = await requireConnectedProject(projectId, userId);
  const target = { owner: git.owner, repo: git.repo };
  const octokit = await getOctokit(
    userId,
    await resolveReadAccess(userId, target),
  );
  if (!octokit) throw new HttpError(400, "Connect GitHub to read changes.");

  const context = await convex.action(api.git.getSyncContext, {
    internalKey: getInternalKey(),
    projectId,
  });
  const staged = new Set(paths);
  const changes = (context?.changes ?? []).filter((change) =>
    staged.has(change.path),
  );
  if (changes.length === 0) {
    throw new HttpError(400, "Stage some changes first.");
  }

  const message = await withGithub(() =>
    generateCommitMessage({
      userId,
      projectId,
      octokit,
      target,
      changes,
      signal: request.signal,
    }),
  );
  return NextResponse.json({ message });
});
