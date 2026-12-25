import { NextResponse } from "next/server";
import { z } from "zod";

import type { PackagesAnswer } from "@/features/packages/lib/client";
import { createRateLimiter, RATE_LIMITS } from "@/lib/api/rate-limit";
import {
  handleRoute,
  HttpError,
  parseBody,
  requireUserId,
} from "@/lib/api/route";
import {
  hasVersion,
  latestVersions,
  NPM_NAME,
  searchNpm,
  versionTags,
} from "@/lib/npm-versions";

const name = z.string().max(214).regex(NPM_NAME, "Not a package name");

const bodySchema = z.discriminatedUnion("find", [
  z.object({
    find: z.literal("packages"),
    text: z.string().trim().min(1).max(200),
  }),
  z.object({ find: z.literal("latest"), names: z.array(name).max(300) }),
  z.object({ find: z.literal("tags"), name }),
  z.object({
    find: z.literal("version"),
    name,
    version: z.string().regex(/^\d+\.\d+\.\d+[0-9A-Za-z.+-]{0,100}$/),
  }),
]);

const limit = createRateLimiter(RATE_LIMITS.read);

const answer = async (
  body: z.infer<typeof bodySchema>,
  signal: AbortSignal,
): Promise<PackagesAnswer[typeof body.find]> => {
  switch (body.find) {
    case "packages":
      return { packages: await searchNpm(body.text, signal) };
    case "latest":
      return { latest: await latestVersions([...new Set(body.names)]) };
    case "tags":
      return { tags: await versionTags(body.name, signal) };
    case "version":
      return { exists: await hasVersion(body.name, body.version, signal) };
  }
};

/**
 * Asks the npm registry for the Packages view. Only the package names and the
 * words searched for go there, from this server and not from the browser.
 */
export const POST = handleRoute("packages", async (request: Request) => {
  limit(await requireUserId());
  const body = await parseBody(request, bodySchema);
  try {
    return NextResponse.json(await answer(body, request.signal));
  } catch (error) {
    if (!request.signal.aborted) console.warn("[packages] npm failed", error);
    throw new HttpError(502, "npm didn't answer. Try again.");
  }
});
