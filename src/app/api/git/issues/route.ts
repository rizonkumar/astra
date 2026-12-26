import { NextResponse } from "next/server";
import { z } from "zod";

import {
  issueSearchWords,
  MAX_ISSUE_BODY_CHARS,
  type IssueSummary,
} from "@/features/source-control/lib/issues";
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

import { cutText } from "../../../../../convex/lib/text";

const limit = createRateLimiter(RATE_LIMITS.read);

const PAGE_SIZE = 50;

const querySchema = z.object({
  projectId: projectIdSchema,
  q: z.string().trim().max(200).optional(),
});

interface GithubIssue {
  number: number;
  title: string;
  html_url: string;
  updated_at: string;
  body?: string | null;
  labels: (string | { name?: string | null })[];
  pull_request?: unknown;
}

const toSummary = (issue: GithubIssue): IssueSummary => ({
  number: issue.number,
  title: issue.title,
  url: issue.html_url,
  updatedAt: issue.updated_at,
  labels: issue.labels.flatMap((label) => {
    const name = typeof label === "string" ? label : label.name;
    return name ? [name] : [];
  }),
  body: cutText(issue.body ?? "", 0, MAX_ISSUE_BODY_CHARS),
});

/**
 * Open issues of the project's repository, latest activity first: all of
 * them, the one with the number `q`, or those that match its words.
 */
export const GET = handleRoute("git/issues", async (request: Request) => {
  const userId = await requireUserId();
  limit(userId);
  const { projectId, q = "" } = parseSearchParams(request, querySchema);
  const { git } = await requireConnectedProject(projectId, userId);
  const target = { owner: git.owner, repo: git.repo };
  const { octokit } = await requireReadOctokit(
    userId,
    target,
    "Connect GitHub to list issues.",
  );
  const signal = { request: { signal: request.signal } };
  const number = /^#?(\d{1,9})$/.exec(q)?.[1];
  const words = issueSearchWords(q);

  const issues = await withGithub(async (): Promise<GithubIssue[]> => {
    if (number) {
      try {
        const { data } = await octokit.rest.issues.get({
          ...target,
          ...signal,
          issue_number: Number(number),
        });
        return data.state === "open" ? [data] : [];
      } catch (error) {
        if (isGithubStatus(error, 404, 410)) return [];
        throw error;
      }
    }
    if (words) {
      const { data } = await octokit.rest.search.issuesAndPullRequests({
        q: `repo:${git.owner}/${git.repo} is:issue is:open ${words}`,
        sort: "updated",
        per_page: PAGE_SIZE,
        ...signal,
      });
      return data.items;
    }
    const { data } = await octokit.rest.issues.listForRepo({
      ...target,
      ...signal,
      state: "open",
      sort: "updated",
      per_page: PAGE_SIZE,
    });
    return data;
  });

  return NextResponse.json({
    // GitHub's issue lists include pull requests.
    issues: issues.filter((issue) => !issue.pull_request).map(toSummary),
  });
});
