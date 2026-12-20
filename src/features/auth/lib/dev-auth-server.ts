import "server-only";

import { createPrivateKey, createSign } from "node:crypto";

import {
  DEV_AUTH_AUDIENCE,
  DEV_AUTH_ISSUER,
  DEV_AUTH_KEY_ID,
  DEV_USER,
} from "./dev-auth-shared";

/** True when Clerk's server keys are present; real auth then always wins. */
export const isClerkServerConfigured = () =>
  Boolean(
    process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY &&
    process.env.CLERK_SECRET_KEY,
  );

/**
 * DEV-ONLY: every request is treated as the fixed local user. Checked at
 * runtime (not inlined), so a production server stays inert even when
 * `FLINT_DEV_AUTH=1` leaks into its environment.
 */
export const isDevAuthServerEnabled = () =>
  process.env.NODE_ENV !== "production" &&
  process.env.FLINT_DEV_AUTH === "1" &&
  !isClerkServerConfigured();

const LOOPBACK_HOSTNAMES = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * True for `localhost`/`127.0.0.1`/`[::1]` (any port). Dev auth only answers
 * requests addressed to this machine, which blunts DNS-rebinding and LAN
 * access to a dev server that signs everyone in.
 */
export const isLoopbackHost = (host: string | null) => {
  if (!host) return false;
  const hostname = host.startsWith("[")
    ? host.slice(0, host.indexOf("]") + 1)
    : host.split(":")[0];
  return LOOPBACK_HOSTNAMES.has(hostname.toLowerCase());
};

const TOKEN_TTL_SECONDS = 60 * 60;

const base64url = (input: string | Buffer) =>
  Buffer.from(input).toString("base64url");

/** Signs a short-lived RS256 JWT for the local user, accepted by Convex's customJwt provider. */
export const signDevAuthToken = () => {
  const pem = process.env.FLINT_DEV_AUTH_PRIVATE_KEY;
  if (!pem) {
    throw new Error(
      "FLINT_DEV_AUTH_PRIVATE_KEY is missing. Run `npm run dev:auth-setup`.",
    );
  }
  const key = createPrivateKey(pem.replace(/\\n/g, "\n"));
  const now = Math.floor(Date.now() / 1000);
  const expiresAt = now + TOKEN_TTL_SECONDS;

  const header = { alg: "RS256", typ: "JWT", kid: DEV_AUTH_KEY_ID };
  const payload = {
    iss: DEV_AUTH_ISSUER,
    aud: DEV_AUTH_AUDIENCE,
    sub: DEV_USER.id,
    name: DEV_USER.name,
    email: DEV_USER.email,
    iat: now,
    exp: expiresAt,
  };
  const signingInput = `${base64url(JSON.stringify(header))}.${base64url(
    JSON.stringify(payload),
  )}`;
  const signature = createSign("RSA-SHA256")
    .update(signingInput)
    .sign(key)
    .toString("base64url");

  return { token: `${signingInput}.${signature}`, expiresAt };
};
