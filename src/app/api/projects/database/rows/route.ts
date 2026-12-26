import { NextResponse } from "next/server";
import { z } from "zod";

import { readRow, readTable } from "@/features/database/server/postgres";
import {
  requireDatabase,
  tableAddress,
  tableQuerySchema,
  toHttpError,
} from "@/features/database/server/request";
import { parseSearchParams } from "@/features/source-control/server/request";
import { createRateLimiter, RATE_LIMITS } from "@/lib/api/rate-limit";
import { handleRoute, HttpError, requireUserId } from "@/lib/api/route";

const limit = createRateLimiter(RATE_LIMITS.read);

const querySchema = tableQuerySchema.extend({
  page: z.coerce.number().int().min(0).max(100_000).default(0),
  /** One row by its place in the list, with its values whole. */
  row: z.coerce.number().int().min(0).max(10_000_000).optional(),
});

/** One page of a table's rows, or one whole row, for the project's owner. */
export const GET = handleRoute(
  "projects/database/rows",
  async (request: Request) => {
    const userId = await requireUserId();
    limit(userId);
    const { page, row, ...query } = parseSearchParams(request, querySchema);
    const { connection } = await requireDatabase(query.projectId, userId);
    const address = tableAddress(query);
    if (row !== undefined) {
      const found = await readRow(connection, { ...address, index: row }).catch(
        toHttpError,
      );
      if (!found) throw new HttpError(404, "This row is no longer there.");
      return NextResponse.json({ row: found });
    }
    const found = await readTable(connection, { ...address, page }).catch(
      toHttpError,
    );
    if (!found) throw new HttpError(404, "This table no longer exists.");
    return NextResponse.json(found);
  },
);
