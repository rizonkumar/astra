import { NextResponse } from "next/server";
import { z } from "zod";

import { githubImportRequested } from "@/features/projects/inngest/events";
import {
  getReadGithubToken,
  parseGithubUrl,
} from "@/features/projects/lib/github";
import { inngest } from "@/inngest/client";
import {
  handleRoute,
  HttpError,
  parseBody,
  requireUserId,
} from "@/lib/api/route";
import { convex, getInternalKey } from "@/lib/convex-server";

import { api } from "../../../../../convex/_generated/api";

const bodySchema = z.object({ url: z.string().trim().min(1) });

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
  if (!(await getReadGithubToken(userId))) {
    throw new HttpError(
      400,
      "Connect your GitHub account to import repositories.",
    );
  }

  const projectId = await convex.mutation(api.github.createImportProject, {
    internalKey: getInternalKey(),
    ownerId: userId,
    name: ref.repo,
  });

  await inngest.send(
    githubImportRequested.create({ projectId, userId, ...ref }),
  );

  return NextResponse.json({ projectId });
});
