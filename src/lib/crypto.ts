import "server-only";

import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const ALGORITHM = "aes-256-gcm";
const VERSION = "v1";
const IV_BYTES = 12;
const TAG_BYTES = 16;

let cachedKey: Buffer | null = null;

const getKey = () => {
  if (cachedKey) return cachedKey;
  const raw = process.env.FLINT_ENCRYPTION_KEY;
  if (!raw) {
    throw new Error("FLINT_ENCRYPTION_KEY is not configured");
  }
  const key = Buffer.from(raw, "base64");
  if (key.length !== 32) {
    throw new Error("FLINT_ENCRYPTION_KEY must be 32 bytes, base64-encoded");
  }
  cachedKey = key;
  return key;
};

export const isEncryptionConfigured = () => {
  try {
    getKey();
    return true;
  } catch {
    return false;
  }
};

/** Encrypts a secret as `v1:<iv>:<ciphertext>:<tag>` (each part base64). */
export const encryptSecret = (plaintext: string) => {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGORITHM, getKey(), iv, {
    authTagLength: TAG_BYTES,
  });
  const ciphertext = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return [VERSION, iv, ciphertext, tag]
    .map((part) => (typeof part === "string" ? part : part.toString("base64")))
    .join(":");
};

/** Decrypts a value produced by `encryptSecret`. Throws if it was tampered with. */
export const decryptSecret = (payload: string) => {
  const [version, iv, ciphertext, tag] = payload.split(":");
  if (version !== VERSION || !iv || !ciphertext || !tag) {
    throw new Error("Unsupported encrypted payload");
  }
  const decipher = createDecipheriv(
    ALGORITHM,
    getKey(),
    Buffer.from(iv, "base64"),
    { authTagLength: TAG_BYTES },
  );
  decipher.setAuthTag(Buffer.from(tag, "base64"));
  return Buffer.concat([
    decipher.update(Buffer.from(ciphertext, "base64")),
    decipher.final(),
  ]).toString("utf8");
};
