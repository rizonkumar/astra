import { NextResponse } from "next/server";
import { z } from "zod";

import type { CommitSummary } from "@/features/source-control/lib/types";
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
import { handleRoute, requireUserId } from "@/lib/api/route";

const limit = createRateLimiter(RATE_LIMITS.read);

const COMMITS_PER_PAGE = 30;

const querySchema = z.object({ projectId: projectIdSchema });

/**
 * Recent commits on the connected branch, plus how many of them are newer
 * than the synced head (`behind`; null when the head isn't among them).
 */
export const GET = handleRoute("git/commits", async (request: Request) => {
  const userId = await requireUserId();
  limit(userId);
  const { projectId } = parseSearchParams(request, querySchema);
  const { git } = await requireConnectedProject(projectId, userId);
  const target = { owner: git.owner, repo: git.repo };
  const { octokit } = await requireReadOctokit(
    userId,
    target,
    "Connect GitHub to read history.",
  );

  const data = await withGithub(async () => {
    try {
      const response = await octokit.rest.repos.listCommits({
        ...target,
        sha: git.branch,
        per_page: COMMITS_PER_PAGE,
        request: { signal: request.signal },
      });
      return response.data;
    } catch (error) {
      // An empty repository has no commits (409).
      if (isGithubStatus(error, 409)) return [];
      throw error;
    }
  });
  const commits: CommitSummary[] = data.map((commit) => ({
    sha: commit.sha,
    message: commit.commit.message,
    author:
      commit.author?.login ?? commit.commit.author?.name ?? "Unknown author",
    date: commit.commit.author?.date ?? null,
    url: commit.html_url,
  }));
  const headIndex = git.headSha
    ? commits.findIndex((commit) => commit.sha === git.headSha)
    : -1;
  let behind: number | null = headIndex;
  if (headIndex === -1) behind = git.headSha ? null : commits.length;
  return NextResponse.json({ commits, behind });
});
