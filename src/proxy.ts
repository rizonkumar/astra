import { clerkMiddleware } from "@clerk/nextjs/server";
import { NextResponse, type NextRequest } from "next/server";

import { contentSecurityPolicy, createNonce } from "@/lib/security/csp";

const isClerkConfigured = Boolean(
  process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY && process.env.CLERK_SECRET_KEY,
);

/**
 * Gives the page its Content-Security-Policy. Next reads the nonce from the
 * request's copy of it for its own scripts; the layout uses `x-nonce`.
 */
const withPolicy = (request: NextRequest) => {
  const nonce = createNonce();
  const policy = contentSecurityPolicy({
    nonce,
    convexUrl: process.env.NEXT_PUBLIC_CONVEX_URL,
    clerkPublishableKey: process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY,
    development: process.env.NODE_ENV === "development",
  });
  const headers = new Headers(request.headers);
  headers.set("x-nonce", nonce);
  headers.set("Content-Security-Policy", policy);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set("Content-Security-Policy", policy);
  return response;
};

/**
 * Clerk throws without keys, so a fresh clone with no env would 500 on every
 * page. Without keys we pass requests through and the app shows its setup
 * screen instead.
 *
 * Invariant: this middleware only attaches the session, it does not call
 * `auth.protect()`. Every route handler must therefore authenticate itself
 * (`requireUserId()` via `handleRoute`); the only unauthenticated ones are
 * `/api/inngest` (signature-verified), the dev-only `/api/dev-auth/token`,
 * `/typescript-libs` and `/tailwind-theme` (their packages' public files,
 * prerendered).
 */
export default isClerkConfigured
  ? clerkMiddleware((_auth, request) => withPolicy(request))
  : withPolicy;

export const config = {
  matcher: [
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    "/(api|trpc)(.*)",
  ],
};
