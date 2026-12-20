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

/** True when Clerk and Convex can both start, so sign-in works. */
export const isAuthConfigured = MISSING_AUTH_ENV.length === 0;
