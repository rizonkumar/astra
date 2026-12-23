import { randomBytes } from "node:crypto";

import { getFunctionName } from "convex/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  headers: vi.fn(),
  mutation: vi.fn(),
  take: vi.fn(),
}));

vi.mock("@clerk/nextjs/server", () => ({ auth: mocks.auth }));
vi.mock("next/headers", () => ({ headers: mocks.headers }));
vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn() }));
vi.mock("@/lib/convex-server", () => ({
  convex: {
    // The rate limit has a mock of its own, so `mutation` sees what is saved.
    mutation: (fn: never, args: unknown) =>
      getFunctionName(fn) === "rateLimits:take"
        ? mocks.take(args)
        : mocks.mutation(fn, args),
    query: vi.fn(),
  },
  getInternalKey: () => "internal",
}));

const json = (url: string, body: unknown, headers: HeadersInit = {}) =>
  new Request(`https://flint.test${url}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });

beforeEach(() => {
  vi.resetModules();
  mocks.auth.mockReset();
  mocks.mutation.mockReset();
  mocks.mutation.mockResolvedValue(null);
  mocks.take.mockReset();
  mocks.take.mockResolvedValue(0);
  vi.stubEnv("FLINT_ENCRYPTION_KEY", randomBytes(32).toString("base64"));
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue(new Response("{}", { status: 200 })),
  );
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("GET /api/dev-auth/token", () => {
  const get = (host: string) =>
    new Request(`http://${host}/api/dev-auth/token`, { headers: { host } });

  it("is a 404 in production even when FLINT_DEV_AUTH leaks in", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("FLINT_DEV_AUTH", "1");
    const { GET } = await import("@/app/api/dev-auth/token/route");
    expect((await GET(get("localhost:3000"))).status).toBe(404);
  });

  it("is a 404 when Clerk is configured or the host isn't loopback", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("FLINT_DEV_AUTH", "1");
    const { GET } = await import("@/app/api/dev-auth/token/route");
    expect((await GET(get("192.168.1.5:3000"))).status).toBe(404);
    expect((await GET(get("evil.example"))).status).toBe(404);

    vi.stubEnv("NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY", "pk_test_x");
    vi.stubEnv("CLERK_SECRET_KEY", "sk_test_x");
    expect((await GET(get("localhost:3000"))).status).toBe(404);
  });

  it("answers a failure with a generic 500, never the underlying message", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("FLINT_DEV_AUTH", "1");
    vi.stubEnv("FLINT_DEV_AUTH_PRIVATE_KEY", "");
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { GET } = await import("@/app/api/dev-auth/token/route");
    const response = await GET(get("localhost:3000"));
    expect(response.status).toBe(500);
    expect(JSON.stringify(await response.json())).not.toContain("PRIVATE_KEY");
  });
});

describe("POST /api/settings/keys", () => {
  const key = { provider: "openai", apiKey: "sk-test-1234567890" };

  it("needs a signed-in user", async () => {
    mocks.auth.mockResolvedValue({ userId: null });
    const { POST } = await import("@/app/api/settings/keys/route");
    expect((await POST(json("/api/settings/keys", key))).status).toBe(401);
    expect(mocks.mutation).not.toHaveBeenCalled();
  });

  it("refuses requests from another site", async () => {
    mocks.auth.mockResolvedValue({ userId: "u1" });
    const { POST } = await import("@/app/api/settings/keys/route");
    const response = await POST(
      json("/api/settings/keys", key, { "sec-fetch-site": "cross-site" }),
    );
    expect(response.status).toBe(403);
    expect(mocks.mutation).not.toHaveBeenCalled();
  });

  it("validates the body", async () => {
    mocks.auth.mockResolvedValue({ userId: "u1" });
    const { POST } = await import("@/app/api/settings/keys/route");
    for (const body of [
      { provider: "openai", apiKey: "short" },
      { provider: "openai", apiKey: "has space in it" },
      { provider: "ollama", apiKey: "sk-test-1234567890" },
      { provider: "nope", apiKey: "sk-test-1234567890" },
    ]) {
      expect((await POST(json("/api/settings/keys", body))).status).toBe(400);
    }
  });

  it("stores the key encrypted and returns only a hint", async () => {
    mocks.auth.mockResolvedValue({ userId: "u1" });
    const { POST } = await import("@/app/api/settings/keys/route");
    const response = await POST(json("/api/settings/keys", key));
    expect(response.status).toBe(200);
    expect(JSON.stringify(await response.json())).not.toContain(key.apiKey);
    const [, args] = mocks.mutation.mock.calls[0];
    expect(args.ownerId).toBe("u1");
    expect(args.encryptedKey).toMatch(/^v1:/);
    expect(args.encryptedKey).not.toContain(key.apiKey);
  });

  it("rejects a key the provider says is invalid, without storing it", async () => {
    mocks.auth.mockResolvedValue({ userId: "u1" });
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response("no", { status: 401 })),
    );
    const { POST } = await import("@/app/api/settings/keys/route");
    expect((await POST(json("/api/settings/keys", key))).status).toBe(400);
    expect(mocks.mutation).not.toHaveBeenCalled();
  });

  it("saves unverified when the provider can't be reached", async () => {
    mocks.auth.mockResolvedValue({ userId: "u1" });
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    const { POST } = await import("@/app/api/settings/keys/route");
    const response = await POST(json("/api/settings/keys", key));
    expect(response.status).toBe(200);
    expect((await response.json()).verified).toBe(false);
  });

  it("is a 503 without an encryption key, and 429s after too many tries", async () => {
    mocks.auth.mockResolvedValue({ userId: "u1" });
    vi.stubEnv("FLINT_ENCRYPTION_KEY", "");
    const { POST } = await import("@/app/api/settings/keys/route");
    expect((await POST(json("/api/settings/keys", key))).status).toBe(503);

    vi.stubEnv("FLINT_ENCRYPTION_KEY", randomBytes(32).toString("base64"));
    mocks.take.mockResolvedValue(7);
    const response = await POST(json("/api/settings/keys", key));
    expect(response.status).toBe(429);
    expect(response.headers.get("Retry-After")).toBe("7");
    expect(mocks.take).toHaveBeenLastCalledWith({
      internalKey: "internal",
      userId: "u1",
      name: "secret",
    });
    expect(mocks.mutation).not.toHaveBeenCalled();
  });
});
