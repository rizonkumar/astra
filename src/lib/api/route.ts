import "server-only";

import { auth } from "@clerk/nextjs/server";
import { headers } from "next/headers";
import { NextResponse } from "next/server";
import type { z } from "zod";

import {
  isDevAuthServerEnabled,
  isLoopbackHost,
} from "@/features/auth/lib/dev-auth-server";
import { DEV_USER } from "@/features/auth/lib/dev-auth-shared";

export class HttpError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export const jsonError = (status: number, error: string) =>
  NextResponse.json({ error }, { status });

/**
 * Returns the signed-in Clerk user id or throws a 401. In DEV-ONLY local mode
 * (no Clerk, `FLINT_DEV_AUTH=1`, never in production) loopback requests are
 * the fixed local user.
 */
export const requireUserId = async () => {
  if (isDevAuthServerEnabled()) {
    if (!isLoopbackHost((await headers()).get("host"))) {
      throw new HttpError(401, "Unauthorized");
    }
    return DEV_USER.id;
  }
  const { userId } = await auth();
  if (!userId) {
    throw new HttpError(401, "Unauthorized");
  }
  return userId;
};

/** Parses and validates a JSON body, throwing a 400 with the first issue. */
export const parseBody = async <S extends z.ZodType>(
  request: Request,
  schema: S,
): Promise<z.infer<S>> => {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    throw new HttpError(400, "Request body must be valid JSON");
  }
  const result = schema.safeParse(raw);
  if (!result.success) {
    const issue = result.error.issues[0];
    const path = issue?.path.join(".");
    throw new HttpError(
      400,
      path ? `${path}: ${issue.message}` : (issue?.message ?? "Invalid body"),
    );
  }
  return result.data;
};

/**
 * Wraps a route handler with consistent error handling: `HttpError`s become
 * their status; anything else is logged and returned as a generic 500.
 */
export const handleRoute =
  <A extends unknown[]>(
    name: string,
    handler: (...args: A) => Promise<Response>,
  ) =>
  async (...args: A): Promise<Response> => {
    try {
      return await handler(...args);
    } catch (error) {
      if (error instanceof HttpError) {
        return jsonError(error.status, error.message);
      }
      console.error(`[${name}]`, error);
      return jsonError(500, "Something went wrong. Please try again.");
    }
  };
