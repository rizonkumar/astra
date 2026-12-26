import "server-only";

import { z } from "zod";

import { projectIdSchema } from "@/features/source-control/server/request";
import { HttpError } from "@/lib/api/route";

import type { Id } from "../../../../convex/_generated/dataModel";
import { loadDatabase } from "./connection";
import { DatabaseFailure } from "./postgres";

/** The database of a project the user owns, or a 404. */
export const requireDatabase = async (
  projectId: Id<"projects">,
  userId: string,
) => {
  const found = await loadDatabase(projectId, userId);
  if (!found) throw new HttpError(404, "This project has no database.");
  return found;
};

/** What the database said, as an answer to the browser. */
export const toHttpError = (error: unknown): never => {
  if (error instanceof DatabaseFailure) throw new HttpError(400, error.message);
  throw error;
};

/** Which table, and which of its rows, a request is about. */
export const tableQuerySchema = z.object({
  projectId: projectIdSchema,
  schema: z.string().min(1).max(63),
  table: z.string().min(1).max(63),
  sort: z.string().min(1).max(63).optional(),
  descending: z.literal("true").optional(),
  filter: z.string().trim().max(200).default(""),
});

export const tableAddress = ({
  schema,
  table,
  sort,
  descending,
  filter,
}: z.infer<typeof tableQuerySchema>) => ({
  schema,
  name: table,
  sort: sort ? { column: sort, descending: descending === "true" } : null,
  filter,
});
