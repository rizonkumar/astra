import { AuthConfig } from "convex/server";

type Provider = AuthConfig["providers"][number];

const providers: Provider[] = [];

// Clerk (production and normal development).
if (process.env.CLERK_JWT_ISSUER_DOMAIN) {
  providers.push({
    domain: process.env.CLERK_JWT_ISSUER_DOMAIN,
    applicationID: "convex",
  });
}

// DEV-ONLY local mode (`npm run dev:auth-setup`): accepts JWTs signed by the
// Next.js dev token route for the fixed local user. Only set
// FLINT_DEV_AUTH_JWKS on a local/dev deployment, never in production.
if (process.env.FLINT_DEV_AUTH_JWKS) {
  providers.push({
    type: "customJwt",
    applicationID: "convex",
    issuer: "https://flint.dev-auth.local",
    jwks: process.env.FLINT_DEV_AUTH_JWKS,
    algorithm: "RS256",
  });
}

export default { providers } satisfies AuthConfig;
