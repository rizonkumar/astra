import { NextResponse } from "next/server";
import { z } from "zod";

import { scheduleDue } from "@/features/schedules/server/functions";
import { requireBudget } from "@/features/usage/server/budget";
import { inngest } from "@/inngest/client";
import { createRateLimiter, RATE_LIMITS } from "@/lib/api/rate-limit";
import {
  handleRoute,
  HttpError,
  parseBody,
  requireUserId,
} from "@/lib/api/route";
import { convex, getInternalKey } from "@/lib/convex-server";

import { api } from "../../../../../convex/_generated/api";
import type { Id } from "../../../../../convex/_generated/dataModel";

const limit = createRateLimiter(RATE_LIMITS.expensive);

const bodySchema = z.object({ scheduleId: z.string().min(1).max(64) });

/** Runs a schedule now, whatever its time; its next run stays as it was. */
export const POST = handleRoute("schedules/run", async (request: Request) => {
  const userId = await requireUserId();
  limit(userId);
  const body = await parseBody(request, bodySchema);
  const scheduleId = body.scheduleId as Id<"schedules">;
  const found = await convex.query(api.schedules.getForServer, {
    internalKey: getInternalKey(),
    id: scheduleId,
  });
  if (found?.ownerId !== userId) throw new HttpError(404, "Schedule not found");
  await requireBudget(userId, found.schedule.modelRef);
  await inngest.send(scheduleDue.create({ scheduleId }));
  return NextResponse.json({ ok: true });
});
