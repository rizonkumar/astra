import "server-only";

import { NextResponse } from "next/server";
import { z } from "zod";

import { HttpError } from "@/lib/api/route";

import { parseFigmaLink } from "../lib/figma-url";
import { FigmaError } from "./client";

export const figmaLinkSchema = z.string().trim().min(1).max(2_000);

/** The frame a request's link is to, or a 400 that says why it can't be used. */
export const requireFigmaLink = (url: string) => {
  const parsed = parseFigmaLink(url);
  if (!parsed.ok) throw new HttpError(400, parsed.reason);
  return parsed.link;
};

/**
 * Runs what reads Figma; its failures answer with a `code` next to the
 * message, so the page knows when a new token would help.
 */
export const withFigmaErrors = async (run: () => Promise<Response>) => {
  try {
    return await run();
  } catch (error) {
    if (!(error instanceof FigmaError)) throw error;
    return NextResponse.json(
      { error: error.message, code: error.code },
      {
        status: error.status,
        ...(error.retryAfter && {
          headers: { "Retry-After": String(error.retryAfter) },
        }),
      },
    );
  }
};
