import { clerkMiddleware } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";

const isClerkConfigured = Boolean(
  process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY && process.env.CLERK_SECRET_KEY,
);

/**
 * Clerk throws without keys, so a fresh clone with no env would 500 on every
 * page. Without keys we pass requests through and the app shows its setup
 * screen instead.
 *
 * Invariant: this middleware only attaches the session, it does not call
 * `auth.protect()`. Every route handler must therefore authenticate itself
 * (`requireUserId()` via `handleRoute`); the only unauthenticated ones are
 * `/api/inngest` (signature-verified), the dev-only `/api/dev-auth/token` and
 * `/typescript-libs` (TypeScript's public library files, prerendered).
 */
export default isClerkConfigured
  ? clerkMiddleware()
  : () => NextResponse.next();

export const config = {
  matcher: [
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    "/(api|trpc)(.*)",
  ],
};
