import { NextResponse } from "next/server";
import { z } from "zod";

import { postComments } from "@/features/pull-review/server/pull";
import { createRateLimiter, RATE_LIMITS } from "@/lib/api/rate-limit";
import {
  handleRoute,
  HttpError,
  parseBody,
  requireUserId,
} from "@/lib/api/route";
import { convex, getInternalKey } from "@/lib/convex-server";

import { api } from "../../../../../../convex/_generated/api";
import type { Id } from "../../../../../../convex/_generated/dataModel";
import { MAX_PULL_COMMENTS } from "../../../../../../convex/lib/pullReviews";

const limit = createRateLimiter(RATE_LIMITS.write);

const idSchema = z.string().min(1).max(64);
const bodySchema = z.object({
  conversationId: idSchema,
  ids: z.array(idSchema).min(1).max(MAX_PULL_COMMENTS),
});

/** Posts the picked draft comments of a review thread to its pull request. */
export const POST = handleRoute(
  "git/pulls/comments",
  async (request: Request) => {
    const userId = await requireUserId();
    limit(userId);
    const { conversationId, ids } = await parseBody(request, bodySchema);
    const internalKey = getInternalKey();
    const claimed = await convex.mutation(api.pullReviews.claim, {
      internalKey,
      userId,
      conversationId: conversationId as Id<"conversations">,
      ids: ids as Id<"pullComments">[],
    });
    if (!claimed) throw new HttpError(404, "Thread not found");
    if (claimed.comments.length === 0) {
      throw new HttpError(409, "Those comments were already posted.");
    }

    // One review per commit: later drafts can be about a newer push.
    const byCommit = new Map<string, typeof claimed.comments>();
    for (const comment of claimed.comments) {
      const others = byCommit.get(comment.headSha) ?? [];
      byCommit.set(comment.headSha, [...others, comment]);
    }
    let posted = 0;
    let failure: unknown = null;
    for (const [headSha, comments] of byCommit) {
      let url: string | null = null;
      try {
        url = failure
          ? null
          : await postComments(userId, claimed.review, headSha, comments);
      } catch (error) {
        failure = error;
      }
      await convex.mutation(api.pullReviews.settle, {
        internalKey,
        ids: comments.map((comment) => comment._id),
        url,
      });
      if (url) posted += comments.length;
    }
    if (failure) throw failure;
    return NextResponse.json({ posted });
  },
);
