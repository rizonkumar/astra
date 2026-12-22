import { AuthConfig } from "convex/server";

type Provider = AuthConfig["providers"][number];

const providers: Provider[] = [];

/** Reading a variable nobody set throws in this file; both of these are optional. */
const optional = (read: () => string | undefined) => {
  try {
    return read();
  } catch {
    return undefined;
  }
};
const clerkIssuer = optional(() => process.env.CLERK_JWT_ISSUER_DOMAIN);
const devAuthKeys = optional(() => process.env.FLINT_DEV_AUTH_JWKS);

// Clerk (production and normal development).
if (clerkIssuer) {
  providers.push({
    domain: clerkIssuer,
    applicationID: "convex",
  });
}

// DEV-ONLY local mode (`npm run dev:auth-setup`): accepts JWTs signed by the
// Next.js dev token route for the fixed local user. Only set
// FLINT_DEV_AUTH_JWKS on a local/dev deployment, never in production.
if (devAuthKeys) {
  providers.push({
    type: "customJwt",
    applicationID: "convex",
    issuer: "https://flint.dev-auth.local",
    jwks: devAuthKeys,
    algorithm: "RS256",
  });
}

export default { providers } satisfies AuthConfig;
