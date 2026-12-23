import { NextResponse } from "next/server";
import { z } from "zod";

import { DEFAULT_CONVERSATION_TITLE } from "@/features/conversations/constants";
import { loadFrame, storeFrame } from "@/features/figma/server/frame";
import {
  figmaLinkSchema,
  requireFigmaLink,
  withFigmaErrors,
} from "@/features/figma/server/route";
import { randomProjectName } from "@/features/projects/utils/random-project-name";
import { requireBudget } from "@/features/usage/server/budget";
import { resolveModel } from "@/lib/ai";
import { dispatchAgentRunOrFail } from "@/lib/api/dispatch";
import { sharedRateLimiter } from "@/lib/api/rate-limit";
import { handleRoute, parseBody, requireUserId } from "@/lib/api/route";
import { convex, getInternalKey } from "@/lib/convex-server";

import { api } from "../../../../../convex/_generated/api";

/** Two calls to Figma, a download and an upload, before the run starts. */
export const maxDuration = 120;

const limit = sharedRateLimiter("run");

const bodySchema = z.object({
  url: figmaLinkSchema,
  notes: z.string().trim().max(4_000).default(""),
  modelRef: z.string().min(1).optional(),
});

/** "Sign in / Mobile" → "sign-in-mobile". */
const nameFromFrame = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+/, "")
    .slice(0, 40)
    .replace(/-+$/, "") || randomProjectName();

/**
 * The first message. The frame's name isn't in it: whoever drew the file
 * chose it, and this is read as the user's own words.
 */
const firstMessage = (notes: string) =>
  ["Build the attached Figma frame as a working page.", notes]
    .filter(Boolean)
    .join("\n\n");

/**
 * Creates a project from a Figma frame and starts the agent building it.
 * Figma is read first, so a link that can't be used leaves no project behind.
 */
export const POST = handleRoute(
  "projects/create-from-figma",
  async (request: Request) => {
    const userId = await requireUserId();
    await limit(userId);
    const { url, notes, modelRef } = await parseBody(request, bodySchema);
    const link = requireFigmaLink(url);
    await requireBudget(userId, modelRef);
    await resolveModel({ userId, purpose: "chat", modelRef });

    return withFigmaErrors(async () => {
      const frame = await loadFrame(userId, link);
      const files = await storeFrame(frame);
      const { projectId, conversationId, assistantMessageId, runId } =
        await convex.mutation(api.system.createProjectForServer, {
          internalKey: getInternalKey(),
          ownerId: userId,
          name: nameFromFrame(frame.name),
          conversationTitle: DEFAULT_CONVERSATION_TITLE,
          prompt: firstMessage(notes),
          design: { figma: { ...link, name: frame.name }, files },
        });

      await dispatchAgentRunOrFail({
        messageId: assistantMessageId,
        runId,
        conversationId,
        projectId,
        userId,
        modelRef,
      });
      return NextResponse.json({ projectId, conversationId });
    });
  },
);
