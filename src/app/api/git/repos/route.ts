import { NextResponse } from "next/server";
import { z } from "zod";

import type { RepoSummary } from "@/features/source-control/lib/types";
import {
  requireUserOctokit,
  withGithub,
} from "@/features/source-control/server/github";
import { parseSearchParams } from "@/features/source-control/server/request";
import { createRateLimiter, RATE_LIMITS } from "@/lib/api/rate-limit";
import { handleRoute, requireUserId } from "@/lib/api/route";

const limit = createRateLimiter(RATE_LIMITS.read);

const PAGE_SIZE = 100;
const MAX_SEARCH_PAGES = 10;

const querySchema = z.object({ q: z.string().trim().max(100).optional() });

/** The signed-in user's repositories, most recently pushed first, filtered by `q`. */
export const GET = handleRoute("git/repos", async (request: Request) => {
  const userId = await requireUserId();
  limit(userId);
  const { q } = parseSearchParams(request, querySchema);
  const octokit = await requireUserOctokit(userId);

  const listPage = (page: number) =>
    octokit.rest.repos.listForAuthenticatedUser({
      sort: "pushed",
      per_page: PAGE_SIZE,
      page,
      affiliation: "owner,collaborator,organization_member",
    });
  const repos = await withGithub(async () => {
    const { data } = await listPage(1);
    // A search looks further back than the newest hundred.
    for (let page = 2; q && page <= MAX_SEARCH_PAGES; page++) {
      if (data.length < (page - 1) * PAGE_SIZE) break;
      data.push(...(await listPage(page)).data);
    }
    return data;
  });
  const needle = q?.toLowerCase();
  const result: RepoSummary[] = repos
    .filter(
      (repo) =>
        repo.permissions?.push !== false &&
        (!needle || repo.full_name.toLowerCase().includes(needle)),
    )
    .slice(0, 50)
    .map((repo) => ({
      owner: repo.owner.login,
      name: repo.name,
      private: repo.private,
      defaultBranch: repo.default_branch,
    }));
  return NextResponse.json({ repos: result });
});
