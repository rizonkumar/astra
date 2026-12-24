import "server-only";

import { z } from "zod";

import { HttpError } from "@/lib/api/route";

import type { Id } from "../../../../convex/_generated/dataModel";
import { BRANCH_NAME } from "../lib/types";

export const projectIdSchema = z
  .string()
  .min(1)
  .transform((value) => value as Id<"projects">);

export const branchNameSchema = z
  .string()
  .trim()
  .regex(BRANCH_NAME, "Enter a valid branch name, like feature/login");

export const pathsSchema = z
  .array(z.string().min(1).max(1024))
  .min(1)
  .max(2000);

/** What the browser calls a push or pull it asks for. */
export const syncIdSchema = z.string().min(1).max(64).optional();

/** Parses and validates query parameters, throwing a 400 with the first issue. */
export const parseSearchParams = <S extends z.ZodType>(
  request: Request,
  schema: S,
): z.infer<S> => {
  const params = Object.fromEntries(new URL(request.url).searchParams);
  const result = schema.safeParse(params);
  if (!result.success) {
    const issue = result.error.issues[0];
    throw new HttpError(400, issue?.message ?? "Invalid query");
  }
  return result.data;
};
