import { NextResponse } from "next/server";
import { z } from "zod";

import { publishThread } from "@/features/sharing/server/publish-thread";
import { sharedRateLimiter } from "@/lib/api/rate-limit";
import { handleRoute, parseBody, requireUserId } from "@/lib/api/route";

import type { Id } from "../../../../../convex/_generated/dataModel";

/** A long thread is read, cleaned and saved within the request. */
export const maxDuration = 120;

const limit = sharedRateLimiter("share");

const bodySchema = z.object({ conversationId: z.string().min(1).max(64) });

/**
 * Makes the thread's public link, or brings the page behind it up to date.
 * Only for the project's owner, which Convex checks.
 */
export const POST = handleRoute("threads/share", async (request: Request) => {
  const userId = await requireUserId();
  const { conversationId } = await parseBody(request, bodySchema);
  await limit(userId);
  const token = await publishThread(
    userId,
    conversationId as Id<"conversations">,
  );
  return NextResponse.json({ token });
});
