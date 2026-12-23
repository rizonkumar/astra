import { NextResponse } from "next/server";
import { z } from "zod";

import { withStagedParts } from "@/features/source-control/lib/staging";
import { generateCommitMessage } from "@/features/source-control/server/commit-message";
import {
  requireConnectedProject,
  withGithub,
} from "@/features/source-control/server/github";
import {
  pathsSchema,
  projectIdSchema,
} from "@/features/source-control/server/request";
import { requireReadOctokit } from "@/lib/api/github";
import { sharedRateLimiter } from "@/lib/api/rate-limit";
import {
  handleRoute,
  HttpError,
  parseBody,
  requireUserId,
} from "@/lib/api/route";
import { convex, getInternalKey } from "@/lib/convex-server";

import { api } from "../../../../../convex/_generated/api";

const bodySchema = z.object({ projectId: projectIdSchema, paths: pathsSchema });

const limit = sharedRateLimiter("run");

/** An AI-written commit message for the staged changes. */
export const POST = handleRoute("git/message", async (request: Request) => {
  const userId = await requireUserId();
  await limit(userId);
  const { projectId, paths } = await parseBody(request, bodySchema);
  const { git } = await requireConnectedProject(projectId, userId);
  const target = { owner: git.owner, repo: git.repo };
  const { octokit } = await requireReadOctokit(
    userId,
    target,
    "Connect GitHub to read changes.",
  );

  const context = await convex.action(api.git.getSyncContext, {
    internalKey: getInternalKey(),
    projectId,
  });
  const staged = new Set(paths);
  const inParts = await convex.query(api.git.readStaged, {
    internalKey: getInternalKey(),
    projectId,
    paths,
  });
  const parts = inParts.filter((part) => part.changed);
  const skipped = new Set(inParts.map((part) => part.path));
  const changes = withStagedParts(
    (context?.changes ?? []).filter(
      (change) => staged.has(change.path) && !skipped.has(change.path),
    ),
    parts,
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
      stagedText: new Map(parts.map((part) => [part.path, part.content])),
      signal: request.signal,
    }),
  );
  return NextResponse.json({ message });
});
