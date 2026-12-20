import { NextResponse } from "next/server";

import {
  isDevAuthServerEnabled,
  isLoopbackHost,
  signDevAuthToken,
} from "@/features/auth/lib/dev-auth-server";

/**
 * DEV-ONLY: issues a Convex JWT for the fixed local user. 404s unless dev auth
 * is on (never in production) and the request names a loopback host.
 */
export const GET = (request: Request) => {
  if (
    !isDevAuthServerEnabled() ||
    !isLoopbackHost(request.headers.get("host"))
  ) {
    return new NextResponse(null, { status: 404 });
  }
  try {
    return NextResponse.json(signDevAuthToken(), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    console.error("[dev-auth/token]", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Dev auth failed" },
      { status: 500 },
    );
  }
};
