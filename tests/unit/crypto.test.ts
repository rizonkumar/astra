import { randomBytes } from "node:crypto";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const KEY = randomBytes(32).toString("base64");

/** `crypto.ts` caches the key at module level, so load a fresh copy per test. */
const load = async () => {
  vi.resetModules();
  return import("@/lib/crypto");
};

beforeEach(() => {
  vi.stubEnv("FLINT_ENCRYPTION_KEY", KEY);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("encryptSecret / decryptSecret", () => {
  it("round-trips text, including empty and non-ASCII", async () => {
    const { encryptSecret, decryptSecret } = await load();
    for (const secret of ["sk-test-123", "", "пароль 🔑"]) {
      expect(decryptSecret(encryptSecret(secret))).toBe(secret);
    }
  });

  it("uses a fresh IV, so the same secret encrypts differently", async () => {
    const { encryptSecret } = await load();
    expect(encryptSecret("same")).not.toBe(encryptSecret("same"));
  });

  it("writes v1:<iv>:<ciphertext>:<tag> with a 12-byte IV and 16-byte tag", async () => {
    const { encryptSecret } = await load();
    const [version, iv, , tag] = encryptSecret("x").split(":");
    expect(version).toBe("v1");
    expect(Buffer.from(iv, "base64")).toHaveLength(12);
    expect(Buffer.from(tag, "base64")).toHaveLength(16);
  });

  it("rejects a tampered ciphertext or tag", async () => {
    const { encryptSecret, decryptSecret } = await load();
    const [version, iv, ciphertext, tag] = encryptSecret("secret").split(":");
    const flip = (b64: string) => {
      const bytes = Buffer.from(b64, "base64");
      bytes[0] ^= 1;
      return bytes.toString("base64");
    };
    expect(() =>
      decryptSecret([version, iv, flip(ciphertext), tag].join(":")),
    ).toThrow();
    expect(() =>
      decryptSecret([version, iv, ciphertext, flip(tag)].join(":")),
    ).toThrow();
  });

  it("rejects payloads of the wrong shape, version or lengths", async () => {
    const { encryptSecret, decryptSecret } = await load();
    const [, iv, ciphertext, tag] = encryptSecret("secret").split(":");
    const bad = [
      "",
      "garbage",
      `v2:${iv}:${ciphertext}:${tag}`,
      `v1:${iv}:${ciphertext}`,
      `v1:${iv}:${ciphertext}:${tag}:extra`,
      `v1::${ciphertext}:${tag}`,
      `v1:${iv}:${ciphertext}:`,
      // IV and tag of the wrong size.
      `v1:${Buffer.alloc(8).toString("base64")}:${ciphertext}:${tag}`,
      `v1:${iv}:${ciphertext}:${Buffer.alloc(4).toString("base64")}`,
    ];
    for (const payload of bad) {
      expect(() => decryptSecret(payload), payload).toThrow(
        "Unsupported encrypted payload",
      );
    }
  });

  it("can't decrypt with a different key", async () => {
    const first = await load();
    const payload = first.encryptSecret("secret");
    vi.stubEnv("FLINT_ENCRYPTION_KEY", randomBytes(32).toString("base64"));
    const second = await load();
    expect(() => second.decryptSecret(payload)).toThrow();
  });
});

describe("isEncryptionConfigured", () => {
  it("is true with a 32-byte key", async () => {
    expect((await load()).isEncryptionConfigured()).toBe(true);
  });

  it("is false when the key is missing or the wrong size", async () => {
    vi.stubEnv("FLINT_ENCRYPTION_KEY", "");
    expect((await load()).isEncryptionConfigured()).toBe(false);
    vi.stubEnv("FLINT_ENCRYPTION_KEY", randomBytes(16).toString("base64"));
    expect((await load()).isEncryptionConfigured()).toBe(false);
  });
});
