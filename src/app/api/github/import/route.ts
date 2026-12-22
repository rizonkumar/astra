import { NextResponse } from "next/server";
import { z } from "zod";

import { parseGithubUrl } from "@/features/projects/lib/github-url";
import { withGithub } from "@/features/source-control/server/github";
import { getBranchHead } from "@/features/source-control/server/repo";
import { startSync } from "@/features/source-control/server/start-sync";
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

const bodySchema = z.object({ url: z.string().trim().min(1).max(500) });

/**
 * Dashboard "Import from GitHub": creates a project connected to the
 * repository and pulls it in the background.
 */
export const POST = handleRoute("github/import", async (request: Request) => {
  const userId = await requireUserId();
  limit(userId);
  const { url } = await parseBody(request, bodySchema);

  const ref = parseGithubUrl(url);
  if (!ref) {
    throw new HttpError(
      400,
      "Enter a GitHub repository URL like github.com/owner/repo",
    );
  }
  const { octokit, access } = await requireReadOctokit(
    userId,
    ref,
    "Connect GitHub to import.",
  );
  const repo = await withGithub(async () => {
    const { data } = await octokit.rest.repos.get({
      owner: ref.owner,
      repo: ref.repo,
      request: { signal: request.signal },
    });
    return data;
  });
  const { branch } = ref;
  if (
    branch &&
    !(await withGithub(() => getBranchHead(octokit, ref, branch)))
  ) {
    throw new HttpError(
      404,
      `There's no branch "${branch}" in this repository. Use the link of the repository or of one of its branches, not of a folder.`,
    );
  }

  const internalKey = getInternalKey();
  const projectId = await convex.mutation(api.github.createImportProject, {
    internalKey,
    ownerId: userId,
    name: repo.name,
  });
  try {
    await convex.mutation(api.git.connect, {
      internalKey,
      projectId,
      owner: repo.owner.login,
      repo: repo.name,
      branch: ref.branch ?? repo.default_branch,
    });
    await startSync({
      projectId,
      userId,
      access,
      operation: { kind: "pull", replace: false, importing: true },
    });
  } catch (error) {
    // Don't leave a project stuck "importing" that nothing is importing.
    // A failure here must not hide the original error.
    await convex
      .mutation(api.github.setImportStatus, {
        internalKey,
        projectId,
        status: "failed",
        error: "Couldn't start the import. Try again.",
      })
      .catch(() => {});
    throw error;
  }

  return NextResponse.json({ projectId });
});
