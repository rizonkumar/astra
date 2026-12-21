import { NextResponse } from "next/server";

import {
  isDevAuthServerEnabled,
  isLoopbackHost,
  signDevAuthToken,
} from "@/features/auth/lib/dev-auth-server";
import { handleRoute } from "@/lib/api/route";

/**
 * DEV-ONLY: issues a Convex JWT for the fixed local user. 404s unless dev auth
 * is on (never in production) and the request names a loopback host. Failures
 * return the generic error, never the underlying message.
 */
export const GET = handleRoute("dev-auth/token", async (request: Request) => {
  if (
    !isDevAuthServerEnabled() ||
    !isLoopbackHost(request.headers.get("host"))
  ) {
    return new NextResponse(null, { status: 404 });
  }
  return NextResponse.json(signDevAuthToken(), {
    headers: { "Cache-Control": "no-store" },
  });
});
