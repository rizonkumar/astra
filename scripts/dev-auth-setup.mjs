#!/usr/bin/env node
/**
 * DEV-ONLY: sets up Flint's zero-account local mode.
 *
 *   npm run dev:auth-setup            (add --rotate to make a new keypair)
 *
 * - Generates an RS256 keypair for the local sign-in and writes
 *   FLINT_DEV_AUTH=1, NEXT_PUBLIC_FLINT_DEV_AUTH=1, INNGEST_DEV=1 and
 *   FLINT_DEV_AUTH_PRIVATE_KEY to .env.local (other lines are kept).
 * - Fills FLINT_ENCRYPTION_KEY and FLINT_CONVEX_INTERNAL_KEY if missing.
 * - Sets FLINT_DEV_AUTH_JWKS (public key as a data: URI) and
 *   FLINT_CONVEX_INTERNAL_KEY on the Convex deployment in .env.local.
 *
 * Dev auth signs every visitor in as one fixed user. The app ignores it in
 * production builds and whenever Clerk keys are set, and this script refuses
 * to touch a production Convex deployment.
 */
import { spawnSync } from "node:child_process";
import {
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  randomBytes,
} from "node:crypto";
import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

// Keep in sync with src/features/auth/lib/dev-auth-shared.ts.
const KEY_ID = "flint-dev-auth-1";

const envPath = resolve(process.cwd(), ".env.local");
const rotate = process.argv.includes("--rotate");

const log = (message) => console.log(`[dev-auth-setup] ${message}`);
const fail = (message) => {
  console.error(`[dev-auth-setup] ${message}`);
  process.exit(1);
};

/** Minimal .env parser: KEY=value, KEY="value" (with \n escapes) or KEY='value'. */
const parseEnv = (text) => {
  const values = new Map();
  for (const line of text.split(/\r?\n/)) {
    const match = line.match(
      /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/,
    );
    if (!match) continue;
    let value = match[2].trim();
    if (value.startsWith('"') && value.endsWith('"') && value.length >= 2) {
      value = value.slice(1, -1).replace(/\\n/g, "\n");
    } else if (
      value.startsWith("'") &&
      value.endsWith("'") &&
      value.length >= 2
    ) {
      value = value.slice(1, -1);
    } else {
      value = value.replace(/\s+#.*$/, "");
    }
    values.set(match[1], value);
  }
  return values;
};

/** Replaces `KEY=...` lines in place and appends new keys, keeping everything else. */
const updateEnvText = (text, updates) => {
  const pending = new Map(Object.entries(updates));
  const lines = text.length ? text.split(/\r?\n/) : [];
  const next = lines.map((line) => {
    const match = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/);
    if (!match || !pending.has(match[1])) return line;
    const value = pending.get(match[1]);
    pending.delete(match[1]);
    return `${match[1]}=${value}`;
  });
  if (pending.size) {
    while (next.length && next[next.length - 1].trim() === "") next.pop();
    next.push(
      "",
      "# DEV-ONLY local mode (npm run dev:auth-setup). Signs everyone in as one",
      "# local user; ignored in production builds and when Clerk keys are set.",
    );
    for (const [key, value] of pending) next.push(`${key}=${value}`);
  }
  return `${next.join("\n").replace(/\n*$/, "")}\n`;
};

const npx = process.platform === "win32" ? "npx.cmd" : "npx";

const isWindows = process.platform === "win32";

/**
 * On Windows the command runs through cmd.exe (`shell: true`), which splits
 * unquoted arguments at `;` and `=` (a data: URI has both), so quote them;
 * cmd.exe takes a doubled quote inside quotes as a literal one.
 */
const shellArg = (arg) => (isWindows ? `"${arg.replace(/"/g, '""')}"` : arg);

const convexEnv = (args, deployment) => {
  const result = spawnSync(npx, ["convex", "env", ...args.map(shellArg)], {
    encoding: "utf8",
    env: {
      ...process.env,
      // An anonymous local deployment needs this so the CLI skips login.
      ...(deployment.startsWith("anonymous:") && !process.env.CONVEX_AGENT_MODE
        ? { CONVEX_AGENT_MODE: "anonymous" }
        : {}),
    },
    shell: isWindows,
  });
  return {
    ok: result.status === 0,
    stdout: (result.stdout ?? "").trim(),
    stderr: (result.stderr ?? "").trim(),
  };
};

const text = existsSync(envPath) ? readFileSync(envPath, "utf8") : "";
const env = parseEnv(text);

const deployment =
  env.get("CONVEX_DEPLOYMENT") ?? process.env.CONVEX_DEPLOYMENT ?? "";
if (!deployment) {
  fail(
    "No CONVEX_DEPLOYMENT in .env.local. Run `CONVEX_AGENT_MODE=anonymous npx convex dev` once to create a local deployment, then run this again.",
  );
}
if (deployment.startsWith("prod:")) {
  fail(
    `Refusing to set dev-auth keys on a production deployment (${deployment}).`,
  );
}

// 1. Keypair: reuse the existing private key unless --rotate.
let privatePem = rotate ? "" : (env.get("FLINT_DEV_AUTH_PRIVATE_KEY") ?? "");
if (privatePem) {
  try {
    createPrivateKey(privatePem);
    log("Reusing the existing dev-auth keypair (pass --rotate for a new one).");
  } catch {
    log(
      "Existing FLINT_DEV_AUTH_PRIVATE_KEY is invalid; generating a new one.",
    );
    privatePem = "";
  }
}
if (!privatePem) {
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  privatePem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  log("Generated a new RS256 keypair.");
}
const publicJwk = createPublicKey(privatePem).export({ format: "jwk" });
const jwks = {
  keys: [{ ...publicJwk, kid: KEY_ID, alg: "RS256", use: "sig" }],
};
const jwksDataUri = `data:text/plain;charset=utf-8;base64,${Buffer.from(
  JSON.stringify(jwks),
).toString("base64")}`;

// 2. Shared internal key: .env.local, else the deployment's, else a new one.
let internalKey = env.get("FLINT_CONVEX_INTERNAL_KEY") ?? "";
let convexInternalKey = "";
const existingInternal = convexEnv(
  ["get", "FLINT_CONVEX_INTERNAL_KEY"],
  deployment,
);
if (existingInternal.ok) {
  convexInternalKey = existingInternal.stdout.split("\n").pop()?.trim() ?? "";
}
if (!internalKey)
  internalKey = convexInternalKey || randomBytes(32).toString("hex");

// 3. Write .env.local.
const updates = {
  FLINT_DEV_AUTH: "1",
  NEXT_PUBLIC_FLINT_DEV_AUTH: "1",
  // Lets the app talk to the local Inngest dev server without signing keys.
  INNGEST_DEV: "1",
  FLINT_DEV_AUTH_PRIVATE_KEY: `"${privatePem.trim().replace(/\n/g, "\\n")}"`,
};
if (env.get("FLINT_CONVEX_INTERNAL_KEY") !== internalKey) {
  updates.FLINT_CONVEX_INTERNAL_KEY = internalKey;
}
if (!env.get("FLINT_ENCRYPTION_KEY")) {
  updates.FLINT_ENCRYPTION_KEY = randomBytes(32).toString("base64");
}
// The file holds private keys: owner-only. `mode` applies only when the file
// is created, so tighten an existing one too.
writeFileSync(envPath, updateEnvText(text, updates), { mode: 0o600 });
chmodSync(envPath, 0o600);
log(`Updated .env.local (${Object.keys(updates).join(", ")}).`);

// 4. Convex deployment env.
const setConvex = (name, value) => {
  const result = convexEnv(["set", name, value], deployment);
  if (!result.ok) {
    fail(
      `Couldn't set ${name} on Convex:\n${result.stderr || result.stdout}\nIs CONVEX_DEPLOYMENT in .env.local a deployment you can reach?`,
    );
  }
  log(`Set ${name} on the Convex deployment.`);
};
setConvex("FLINT_DEV_AUTH_JWKS", jwksDataUri);
if (convexInternalKey !== internalKey) {
  setConvex("FLINT_CONVEX_INTERNAL_KEY", internalKey);
}

log("Done. Start everything with `npm run dev:local`.");
if (
  env.get("NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY") ||
  env.get("CLERK_SECRET_KEY")
) {
  log(
    "Note: Clerk keys are set in .env.local, so the app keeps using Clerk and ignores dev auth. Remove them to use local mode.",
  );
}
