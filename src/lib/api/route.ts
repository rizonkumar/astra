import "server-only";

import { auth } from "@clerk/nextjs/server";
import { headers } from "next/headers";
import * as Sentry from "@sentry/nextjs";
import { ConvexError } from "convex/values";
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
    /** Extra response headers, e.g. `Retry-After` on a 429. */
    public readonly headers?: Record<string, string>,
  ) {
    super(message);
  }
}

export const jsonError = (
  status: number,
  error: string,
  headers?: Record<string, string>,
) =>
  NextResponse.json(
    { error },
    { status, headers: { "Cache-Control": "private, no-store", ...headers } },
  );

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

/** Authenticated responses are per user: unless a route chose its own caching, keep them out of shared caches. */
const withDefaultCaching = (response: Response) => {
  try {
    if (!response.headers.has("Cache-Control")) {
      response.headers.set("Cache-Control", "private, no-store");
    }
  } catch {
    // Headers of this response are immutable; leave it as the route made it.
  }
  return response;
};

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * Defense in depth against cross-site requests on state-changing routes, on
 * top of the session cookie's SameSite setting: a browser says where a request
 * came from (`Sec-Fetch-Site`, `Origin`), and anything not from this site is
 * refused. Requests with neither header (scripts, curl) pass: they carry no
 * ambient browser credentials to abuse.
 */
const assertSameOrigin = (request: Request) => {
  if (SAFE_METHODS.has(request.method.toUpperCase())) return;
  const site = request.headers.get("sec-fetch-site");
  if (site === "cross-site" || site === "same-site") {
    throw new HttpError(403, "Cross-site requests are not allowed");
  }
  const origin = request.headers.get("origin");
  if (!origin) return;
  // A proxy chain may append hosts ("a.com, b.com"); the first is the client's.
  const host = (
    request.headers.get("x-forwarded-host")?.split(",")[0] ??
    request.headers.get("host")
  )
    ?.trim()
    .toLowerCase();
  let originHost: string | null = null;
  try {
    originHost = new URL(origin).host.toLowerCase();
  } catch {
    // Treated as a mismatch below.
  }
  if (host && originHost !== host) {
    throw new HttpError(403, "Cross-site requests are not allowed");
  }
};

/**
 * Convex rejects an argument that isn't a valid document id (or doesn't match
 * a validator) with an error the client can't tell from a crash. That is the
 * caller's mistake, not ours.
 */
const isConvexArgumentError = (error: unknown) =>
  error instanceof Error &&
  /ArgumentValidationError|Unable to decode ID|Invalid argument `[^`]+` for `db\./.test(
    error.message,
  );

/**
 * Wraps a route handler with consistent error handling: `HttpError`s become
 * their status (headers included); a malformed Convex argument becomes a 400;
 * anything else is logged, reported to Sentry and returned as a generic 500.
 * Mutating requests must come from this site.
 */
export const handleRoute =
  <A extends unknown[]>(
    name: string,
    handler: (...args: A) => Promise<Response>,
  ) =>
  async (...args: A): Promise<Response> => {
    try {
      const [request] = args;
      if (request instanceof Request) assertSameOrigin(request);
      return withDefaultCaching(await handler(...args));
    } catch (error) {
      if (error instanceof HttpError) {
        return jsonError(error.status, error.message, error.headers);
      }
      // What a Convex function tells the user, e.g. "This reply is already running".
      if (error instanceof ConvexError && typeof error.data === "string") {
        return jsonError(400, error.data);
      }
      if (isConvexArgumentError(error)) {
        return jsonError(400, "Invalid request");
      }
      console.error(`[${name}]`, error);
      Sentry.captureException(error, { tags: { route: name } });
      return jsonError(500, "Something went wrong. Please try again.");
    }
  };
