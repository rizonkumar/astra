import { NextResponse } from "next/server";
import { z } from "zod";

import type { PullSummary } from "@/features/pull-review/lib/pulls";
import { issueSearchWords } from "@/features/source-control/lib/issues";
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

const PAGE_SIZE = 50;

const querySchema = z.object({
  projectId: projectIdSchema,
  q: z.string().trim().max(200).optional(),
});

interface GithubPull {
  number: number;
  title: string;
  html_url: string;
  user: { login: string } | null;
}

const toSummary = (pull: GithubPull): PullSummary => ({
  number: pull.number,
  title: pull.title,
  url: pull.html_url,
  author: pull.user?.login ?? null,
});

/**
 * Open pull requests of the project's repository, latest activity first: all
 * of them, the one with the number `q`, or those that match its words.
 */
export const GET = handleRoute("git/pulls", async (request: Request) => {
  const userId = await requireUserId();
  limit(userId);
  const { projectId, q = "" } = parseSearchParams(request, querySchema);
  const { git } = await requireConnectedProject(projectId, userId);
  const target = { owner: git.owner, repo: git.repo };
  const { octokit } = await requireReadOctokit(
    userId,
    target,
    "Connect GitHub to list pull requests.",
  );
  const signal = { request: { signal: request.signal } };
  const number = /^#?(\d{1,9})$/.exec(q)?.[1];
  const words = issueSearchWords(q);

  const pulls = await withGithub(async (): Promise<GithubPull[]> => {
    if (number) {
      try {
        const { data } = await octokit.rest.pulls.get({
          ...target,
          ...signal,
          pull_number: Number(number),
        });
        return data.state === "open" ? [data] : [];
      } catch (error) {
        if (isGithubStatus(error, 404)) return [];
        throw error;
      }
    }
    if (words) {
      const { data } = await octokit.rest.search.issuesAndPullRequests({
        q: `repo:${git.owner}/${git.repo} is:pr is:open ${words}`,
        sort: "updated",
        per_page: PAGE_SIZE,
        ...signal,
      });
      return data.items;
    }
    const { data } = await octokit.rest.pulls.list({
      ...target,
      ...signal,
      state: "open",
      sort: "updated",
      direction: "desc",
      per_page: PAGE_SIZE,
    });
    return data;
  });

  return NextResponse.json({ pulls: pulls.map(toSummary) });
});
