import { exportTable } from "@/features/database/server/postgres";
import {
  requireDatabase,
  tableAddress,
  tableQuerySchema,
  toHttpError,
} from "@/features/database/server/request";
import { parseSearchParams } from "@/features/source-control/server/request";
import { createRateLimiter } from "@/lib/api/rate-limit";
import { handleRoute, HttpError, requireUserId } from "@/lib/api/route";

const limit = createRateLimiter({ limit: 20, windowMs: 60_000 });

/** A table as CSV, for the project's owner. */
export const GET = handleRoute(
  "projects/database/export",
  async (request: Request) => {
    const userId = await requireUserId();
    limit(userId);
    const query = parseSearchParams(request, tableQuerySchema);
    const { connection } = await requireDatabase(query.projectId, userId);
    const found = await exportTable(connection, tableAddress(query)).catch(
      toHttpError,
    );
    if (!found) throw new HttpError(404, "This table no longer exists.");
    return new Response(found.csv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Flint-Rows": String(found.rows),
        "X-Flint-More": String(found.hasMore),
        "X-Flint-Cut": String(found.hasCutValues),
      },
    });
  },
);
