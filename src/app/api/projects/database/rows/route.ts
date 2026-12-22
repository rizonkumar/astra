import { NextResponse } from "next/server";
import { z } from "zod";

import { readTable } from "@/features/database/server/postgres";
import {
  requireDatabase,
  toHttpError,
} from "@/features/database/server/request";
import {
  parseSearchParams,
  projectIdSchema,
} from "@/features/source-control/server/request";
import { createRateLimiter, RATE_LIMITS } from "@/lib/api/rate-limit";
import { handleRoute, HttpError, requireUserId } from "@/lib/api/route";

const limit = createRateLimiter(RATE_LIMITS.read);

const querySchema = z.object({
  projectId: projectIdSchema,
  schema: z.string().min(1).max(63),
  table: z.string().min(1).max(63),
  page: z.coerce.number().int().min(0).max(100_000).default(0),
});

/** One page of a table's rows, for the project's owner. */
export const GET = handleRoute(
  "projects/database/rows",
  async (request: Request) => {
    const userId = await requireUserId();
    limit(userId);
    const { projectId, schema, table, page } = parseSearchParams(
      request,
      querySchema,
    );
    const { connection } = await requireDatabase(projectId, userId);
    const found = await readTable(connection, {
      schema,
      name: table,
      page,
    }).catch(toHttpError);
    if (!found) throw new HttpError(404, "This table no longer exists.");
    return NextResponse.json(found);
  },
);
