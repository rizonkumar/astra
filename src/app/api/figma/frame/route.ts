import { NextResponse } from "next/server";
import { z } from "zod";

import { convexIdSchema } from "@/features/conversations/server/message-schema";
import { loadFrame, storeFrame } from "@/features/figma/server/frame";
import {
  figmaLinkSchema,
  requireFigmaLink,
  withFigmaErrors,
} from "@/features/figma/server/route";
import { sharedRateLimiter } from "@/lib/api/rate-limit";
import {
  HttpError,
  handleRoute,
  parseBody,
  requireUserId,
} from "@/lib/api/route";
import { convex, getInternalKey } from "@/lib/convex-server";

import { api } from "../../../../../convex/_generated/api";
import type { Id } from "../../../../../convex/_generated/dataModel";

/** Two calls to Figma, a download and an upload. */
export const maxDuration = 120;

const bodySchema = z.object({
  projectId: convexIdSchema,
  url: figmaLinkSchema,
});

const limit = sharedRateLimiter("write");

/**
 * Reads a Figma frame with the caller's own token and stores it as files they
 * can attach to a message in this project.
 */
export const POST = handleRoute("figma/frame", async (request: Request) => {
  const userId = await requireUserId();
  await limit(userId);
  const body = await parseBody(request, bodySchema);
  const link = requireFigmaLink(body.url);
  const projectId = body.projectId as Id<"projects">;
  const internalKey = getInternalKey();

  const role = await convex.query(api.system.getRole, {
    internalKey,
    projectId,
    userId,
  });
  if (!role) throw new HttpError(404, "Project not found");
  if (role === "viewer") {
    throw new HttpError(403, "You can view this project but not change it.");
  }

  return withFigmaErrors(async () => {
    const frame = await loadFrame(userId, link);
    const files = await storeFrame(frame);
    const figma = { ...link, name: frame.name };
    await convex.mutation(api.figma.registerFrame, {
      internalKey,
      projectId,
      userId,
      figma,
      storageIds: files.map((file) => file.storageId),
    });
    return NextResponse.json({
      files: files.map((file) => ({ ...file, figma })),
      picture: frame.picture !== null,
    });
  });
});
