import { z } from "zod";

import { copyThread } from "@/features/sharing/server/copy-thread";
import { sharedRateLimiter } from "@/lib/api/rate-limit";
import { handleRoute, parseBody, requireUserId } from "@/lib/api/route";

import type { Id } from "../../../../../convex/_generated/dataModel";

/** A long thread is read and cleaned within the request. */
export const maxDuration = 120;

// Reads the whole thread, as making its public page does.
const limit = sharedRateLimiter("share");

const bodySchema = z.object({ conversationId: z.string().min(1).max(64) });

/**
 * A thread's prompts and replies with secrets taken out, for "Copy as
 * Markdown". For anyone in the project, which Convex checks.
 */
export const POST = handleRoute(
  "threads/markdown",
  async (request: Request) => {
    const userId = await requireUserId();
    const { conversationId } = await parseBody(request, bodySchema);
    await limit(userId);
    const thread = await copyThread(
      userId,
      conversationId as Id<"conversations">,
    );
    // Streamed: hosts limit the size of a body that is sent in one piece.
    return new Response(new Blob([JSON.stringify(thread)]).stream(), {
      headers: { "Content-Type": "application/json" },
    });
  },
);
