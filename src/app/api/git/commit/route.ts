import { NextResponse } from "next/server";
import { z } from "zod";

import {
  toCommitFile,
  type CommitDetail,
} from "@/features/source-control/lib/commit";
import {
  isGithubStatus,
  requireConnectedProject,
  withGithub,
} from "@/features/source-control/server/github";
import {
  parseSearchParams,
  projectIdSchema,
} from "@/features/source-control/server/request";
import { requireReadOctokit } from "@/lib/api/github";
import { createRateLimiter, RATE_LIMITS } from "@/lib/api/rate-limit";
import { handleRoute, HttpError, requireUserId } from "@/lib/api/route";

const limit = createRateLimiter(RATE_LIMITS.read);

const FILES_PER_PAGE = 100;

const querySchema = z.object({
  projectId: projectIdSchema,
  sha: z.string().regex(/^[0-9a-f]{40}$/, "Invalid commit SHA"),
  // GitHub lists at most 3000 files of a commit.
  page: z.coerce.number().int().min(1).max(30).default(1),
});

/** One commit of the connected repository, with a page of its files and diffs. */
export const GET = handleRoute("git/commit", async (request: Request) => {
  const userId = await requireUserId();
  limit(userId);
  const { projectId, sha, page } = parseSearchParams(request, querySchema);
  const { git } = await requireConnectedProject(projectId, userId);
  const target = { owner: git.owner, repo: git.repo };
  const { octokit } = await requireReadOctokit(
    userId,
    target,
    "Connect GitHub to read history.",
  );

  const { data, headers } = await withGithub(async () => {
    try {
      return await octokit.rest.repos.getCommit({
        ...target,
        ref: sha,
        page,
        per_page: FILES_PER_PAGE,
        request: { signal: request.signal },
      });
    } catch (error) {
      // GitHub gives up on diffs it can't build in time.
      if (isGithubStatus(error, 422, 500, 503)) {
        throw new HttpError(
          422,
          "GitHub couldn't show this commit. It may be too large: open it on GitHub.",
        );
      }
      throw error;
    }
  });

  const detail: CommitDetail = {
    sha: data.sha,
    message: data.commit.message,
    author: data.author?.login ?? data.commit.author?.name ?? "Unknown author",
    date: data.commit.author?.date ?? null,
    url: data.html_url,
    parents: data.parents.length,
    additions: data.stats?.additions ?? 0,
    deletions: data.stats?.deletions ?? 0,
    files: (data.files ?? []).map(toCommitFile),
    nextPage: headers.link?.includes('rel="next"') ? page + 1 : null,
  };
  return NextResponse.json(detail);
});
