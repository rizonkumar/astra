import { NextResponse } from "next/server";
import { z } from "zod";

import { githubExportRequested } from "@/features/projects/inngest/events";
import {
  getUserGithubToken,
  requireOwnedProject,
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
import type { Id } from "../../../../../convex/_generated/dataModel";

const bodySchema = z.object({
  projectId: z.string().min(1),
  repoName: z
    .string()
    .trim()
    .min(1)
    .max(100)
    .regex(
      /^[A-Za-z0-9._-]+$/,
      "Use letters, numbers, dots, dashes or underscores",
    ),
  visibility: z.enum(["public", "private"]),
  description: z.string().trim().max(350).optional(),
});

export const POST = handleRoute("github/export", async (request: Request) => {
  const userId = await requireUserId();
  const body = await parseBody(request, bodySchema);
  const projectId = body.projectId as Id<"projects">;

  const project = await requireOwnedProject(projectId, userId);
  if (project.exportStatus === "exporting") {
    throw new HttpError(409, "An export is already running.");
  }
  if (!(await getUserGithubToken(userId))) {
    throw new HttpError(400, "Connect your GitHub account to export.");
  }

  await convex.mutation(api.github.setExportStatus, {
    internalKey: getInternalKey(),
    projectId,
    status: "exporting",
  });

  await inngest.send(
    githubExportRequested.create({
      projectId,
      userId,
      repoName: body.repoName,
      visibility: body.visibility,
      description: body.description || undefined,
    }),
  );

  return NextResponse.json({ ok: true });
});
