import { NextResponse } from "next/server";
import { z } from "zod";

import { parseGithubUrl } from "@/features/projects/lib/github-url";
import {
  getOctokit,
  resolveReadAccess,
  withGithub,
} from "@/features/source-control/server/github";
import { startSync } from "@/features/source-control/server/start-sync";
import {
  handleRoute,
  HttpError,
  parseBody,
  requireUserId,
} from "@/lib/api/route";
import { convex, getInternalKey } from "@/lib/convex-server";

import { api } from "../../../../../convex/_generated/api";

const bodySchema = z.object({ url: z.string().trim().min(1) });

/**
 * Dashboard "Import from GitHub": creates a project connected to the
 * repository and pulls it in the background.
 */
export const POST = handleRoute("github/import", async (request: Request) => {
  const userId = await requireUserId();
  const { url } = await parseBody(request, bodySchema);

  const ref = parseGithubUrl(url);
  if (!ref) {
    throw new HttpError(
      400,
      "Enter a GitHub repository URL like github.com/owner/repo",
    );
  }
  const access = await resolveReadAccess(userId, ref);
  const octokit = await getOctokit(userId, access);
  if (!octokit) throw new HttpError(400, "Connect GitHub to import.");
  const repo = await withGithub(async () => {
    const { data } = await octokit.rest.repos.get({
      owner: ref.owner,
      repo: ref.repo,
    });
    return data;
  });

  const internalKey = getInternalKey();
  const projectId = await convex.mutation(api.github.createImportProject, {
    internalKey,
    ownerId: userId,
    name: repo.name,
  });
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

  return NextResponse.json({ projectId });
});
