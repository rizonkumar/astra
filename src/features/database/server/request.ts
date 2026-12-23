import "server-only";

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
