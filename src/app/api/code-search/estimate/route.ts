import { NextResponse } from "next/server";
import { z } from "zod";

import { listModelChoices } from "@/features/code-search/server/embed";
import { measureProject } from "@/features/code-search/server/request";
import {
  parseSearchParams,
  projectIdSchema,
} from "@/features/source-control/server/request";
import { sharedRateLimiter } from "@/lib/api/rate-limit";
import { handleRoute, requireUserId } from "@/lib/api/route";

/** A large project is counted in many parts. */
export const maxDuration = 60;

const querySchema = z.object({ projectId: projectIdSchema });
const limit = sharedRateLimiter("write");

/** What indexing a project would send, and the models that can do it. */
export const GET = handleRoute(
  "code-search/estimate",
  async (request: Request) => {
    const userId = await requireUserId();
    await limit(userId);
    const { projectId } = parseSearchParams(request, querySchema);
    const [size, models] = await Promise.all([
      measureProject(projectId, userId),
      listModelChoices(userId),
    ]);
    return NextResponse.json({ size, models });
  },
);
