/**
 * Constants for the DEV-ONLY local sign-in, shared by the token route, the
 * client hook and `scripts/dev-auth-setup.mjs` (keep those values in sync).
 */
export const DEV_AUTH_ISSUER = "https://flint.dev-auth.local";
export const DEV_AUTH_AUDIENCE = "convex";
export const DEV_AUTH_KEY_ID = "flint-dev-auth-1";
export const DEV_AUTH_TOKEN_PATH = "/api/dev-auth/token";

export const DEV_USER = {
  id: "dev_user",
  name: "Local developer",
  email: "dev@flint.local",
  initials: "LD",
} as const;
