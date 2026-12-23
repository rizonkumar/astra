import { NextResponse } from "next/server";
import { z } from "zod";

import { deployRequested } from "@/features/deploy/server/events";
import { getDeployToken } from "@/features/deploy/server/tokens";
import {
  DEPLOY_TARGETS,
  normalizeDeployName,
} from "@/features/deploy/lib/targets";
import { requireOwnedProject } from "@/features/source-control/server/github";
import { projectIdSchema } from "@/features/source-control/server/request";
import { inngest } from "@/inngest/client";
import { sharedRateLimiter } from "@/lib/api/rate-limit";
import {
  HttpError,
  handleRoute,
  parseBody,
  requireUserId,
} from "@/lib/api/route";
import { convex, getInternalKey } from "@/lib/convex-server";

import { api } from "../../../../convex/_generated/api";

const command = z.string().trim().max(300);

const bodySchema = z.object({
  projectId: projectIdSchema,
  target: z.enum(["vercel", "netlify"]),
  name: z.string().trim().min(1, "Give the deploy a project name").max(100),
  settings: z.object({
    framework: z.enum(["nextjs", "vite", "static", "other"]),
    buildCommand: command,
    outputDirectory: z
      .string()
      .trim()
      .max(200)
      .refine(
        (dir) => !dir.split("/").includes(".."),
        "Output folder can't contain ..",
      )
      .refine(
        (dir) => !/[\\\u0000-\u001f]/.test(dir),
        "Output folder can't contain backslashes or control characters",
      ),
    installCommand: command,
  }),
  includeEnv: z.boolean().default(false),
});

const limit = sharedRateLimiter("deploy");

/** Records a deploy and queues the background job that runs it. */
export const POST = handleRoute("deploy", async (request: Request) => {
  const userId = await requireUserId();
  await limit(userId);
  const body = await parseBody(request, bodySchema);
  await requireOwnedProject(body.projectId, userId);

  const label = DEPLOY_TARGETS[body.target].label;
  if (!(await getDeployToken(userId, body.target))) {
    throw new HttpError(
      400,
      `Add a ${label} token in Settings → Providers first.`,
    );
  }

  const internalKey = getInternalKey();
  const deploymentId = await convex.mutation(api.deployments.createForServer, {
    internalKey,
    projectId: body.projectId,
    ownerId: userId,
    target: body.target,
    name: normalizeDeployName(body.target, body.name),
    framework: body.settings.framework,
    settings: body.settings,
    includeEnv: body.includeEnv,
  });
  try {
    await inngest.send(
      deployRequested.create({
        deploymentId,
        projectId: body.projectId,
        userId,
        settings: body.settings,
        includeEnv: body.includeEnv,
      }),
    );
  } catch (error) {
    await convex.mutation(api.deployments.updateForServer, {
      internalKey,
      id: deploymentId,
      status: "error",
      error: "Couldn't start the deploy. Try again.",
      failure: "unreachable",
    });
    throw error;
  }
  return NextResponse.json({ deploymentId });
});
