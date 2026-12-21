import { NextResponse } from "next/server";
import { z } from "zod";

import {
  requireConnectedProject,
  withGithub,
} from "@/features/source-control/server/github";
import {
  isStoredContent,
  readBlob,
} from "@/features/source-control/server/repo";
import {
  parseSearchParams,
  projectIdSchema,
} from "@/features/source-control/server/request";
import { requireReadOctokit } from "@/lib/api/github";
import { createRateLimiter, RATE_LIMITS } from "@/lib/api/rate-limit";
import { handleRoute, requireUserId } from "@/lib/api/route";

const limit = createRateLimiter(RATE_LIMITS.read);

const querySchema = z.object({
  projectId: projectIdSchema,
  sha: z.string().regex(/^[0-9a-f]{40}$/, "Invalid blob SHA"),
});

/** The synced text of a file (a git blob of the connected repository). Immutable by SHA. */
export const GET = handleRoute("git/blob", async (request: Request) => {
  const userId = await requireUserId();
  limit(userId);
  const { projectId, sha } = parseSearchParams(request, querySchema);
  const { git } = await requireConnectedProject(projectId, userId);
  const target = { owner: git.owner, repo: git.repo };
  const { octokit } = await requireReadOctokit(
    userId,
    target,
    "Connect GitHub to read files.",
  );

  const buffer = await withGithub(() => readBlob(octokit, target, sha));
  const body = (await isStoredContent(buffer))
    ? { binary: true as const }
    : { binary: false as const, content: buffer.toString("utf-8") };
  return NextResponse.json(body, {
    headers: { "Cache-Control": "private, max-age=31536000, immutable" },
  });
});
