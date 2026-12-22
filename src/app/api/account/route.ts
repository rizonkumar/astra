import { clerkClient } from "@clerk/nextjs/server";
import * as Sentry from "@sentry/nextjs";
import { NextResponse } from "next/server";
import { z } from "zod";

import { isDevAuthServerEnabled } from "@/features/auth/lib/dev-auth-server";
import { DELETE_ACCOUNT_PHRASE } from "@/features/settings/lib/delete-account";
import { sharedRateLimiter } from "@/lib/api/rate-limit";
import {
  handleRoute,
  HttpError,
  parseBody,
  requireUserId,
} from "@/lib/api/route";
import { convex, getInternalKey } from "@/lib/convex-server";

import { api } from "../../../../convex/_generated/api";

const bodySchema = z.object({ confirm: z.literal(DELETE_ACCOUNT_PHRASE) });

const limit = sharedRateLimiter("secret");

/**
 * Settings → Account → "Delete account": the data first, then the sign-in
 * account. In this order a failure can be tried again; the other way round
 * nobody could sign in to finish it. Local mode has data but no account.
 */
export const DELETE = handleRoute("account", async (request: Request) => {
  const userId = await requireUserId();
  await limit(userId);
  await parseBody(request, bodySchema);

  const who = { internalKey: getInternalKey(), userId };
  await convex.mutation(api.account.eraseForServer, who);
  if (isDevAuthServerEnabled()) return NextResponse.json({ deleted: true });

  try {
    await (await clerkClient()).users.deleteUser(userId);
  } catch (error) {
    console.error("[account] deleting the Clerk user failed:", error);
    Sentry.captureException(error, { tags: { route: "account" } });
    throw new HttpError(
      502,
      "Your data is being deleted, but your sign-in account couldn't be. Try again in a minute.",
    );
  }
  try {
    await convex.mutation(api.account.eraseLeftoversForServer, who);
  } catch (error) {
    // The account and its data are gone; this only looks for late writes.
    console.error("[account] scheduling the second look failed:", error);
    Sentry.captureException(error, { tags: { route: "account" } });
  }
  return NextResponse.json({ deleted: true });
});
