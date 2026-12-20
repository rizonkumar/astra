/**
 * Public env vars the auth stack needs. Read with literal `process.env.X`
 * so Next.js inlines them for the client bundle.
 */
export const PUBLIC_AUTH_ENV = {
  NEXT_PUBLIC_CONVEX_URL: process.env.NEXT_PUBLIC_CONVEX_URL,
  NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY:
    process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY,
};

export const MISSING_AUTH_ENV = Object.entries(PUBLIC_AUTH_ENV)
  .filter(([, value]) => !value)
  .map(([name]) => name);

/** True when Clerk and Convex can both start, so real sign-in works. */
export const isClerkConfigured = MISSING_AUTH_ENV.length === 0;

/**
 * DEV-ONLY local sign-in (see `scripts/dev-auth-setup.mjs`). Every visitor is
 * signed in as one fixed local user, so it is only ever on when:
 * - `NEXT_PUBLIC_FLINT_DEV_AUTH=1` was set explicitly,
 * - this is not a production build (`next build` inlines NODE_ENV, so the
 *   whole dev-auth path is dead code there even if the var is set),
 * - Clerk is NOT configured (real auth always wins), and Convex is.
 */
export const isDevAuthEnabled =
  process.env.NODE_ENV !== "production" &&
  process.env.NEXT_PUBLIC_FLINT_DEV_AUTH === "1" &&
  !isClerkConfigured &&
  Boolean(PUBLIC_AUTH_ENV.NEXT_PUBLIC_CONVEX_URL);

/** True when some sign-in (Clerk, or dev-only local auth) can start. */
export const isAuthConfigured = isClerkConfigured || isDevAuthEnabled;
