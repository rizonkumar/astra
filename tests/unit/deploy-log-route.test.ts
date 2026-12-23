import { randomBytes } from "node:crypto";

import { getFunctionName } from "convex/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  mutation: vi.fn(),
  query: vi.fn(),
}));

vi.mock("@clerk/nextjs/server", () => ({ auth: mocks.auth }));
vi.mock("next/headers", () => ({ headers: vi.fn() }));
vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn() }));
vi.mock("@/lib/convex-server", () => ({
  convex: {
    mutation: (fn: never, args: unknown) =>
      getFunctionName(fn) === "rateLimits:take"
        ? 0
        : mocks.mutation(getFunctionName(fn), args),
    query: (fn: never, args: unknown) => mocks.query(getFunctionName(fn), args),
  },
  getInternalKey: () => "internal",
}));

const TOKEN = "vercel_token_123";
const events = (...lines: string[]) =>
  Response.json(
    lines.reverse().map((text) => ({ type: "stderr", payload: { text } })),
  );

let deployment: Record<string, unknown> | null;
let env: string | null;

const post = async () => {
  const { POST } = await import("@/app/api/deploy/log/route");
  const response = await POST(
    new Request("https://flint.test/api/deploy/log", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ deploymentId: "d1" }),
    }),
  );
  return { status: response.status, body: await response.json() };
};
const stored = () => mocks.mutation.mock.calls.map(([, args]) => args);

beforeEach(async () => {
  vi.resetModules();
  vi.clearAllMocks();
  vi.stubEnv("FLINT_ENCRYPTION_KEY", randomBytes(32).toString("base64"));
  const { encryptSecret } = await import("@/lib/crypto");
  const token = encryptSecret(TOKEN);
  env = encryptSecret(JSON.stringify({ DB_PASS: "correct horse" }));
  deployment = {
    _id: "d1",
    projectId: "p1",
    ownerId: "u1",
    target: "vercel",
    status: "error",
    providerDeployId: "dpl_1",
  };
  mocks.auth.mockResolvedValue({ userId: "u1" });
  mocks.query.mockImplementation((name: string) => {
    if (name === "deployments:getForServer") return deployment;
    if (name === "deployments:getTokenForServer") return token;
    if (name === "projectEnv:getForServer") return env && { encrypted: env };
    return { ownerId: "u1" };
  });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("reading a failed deploy's log again", () => {
  it("stores it without the token or the project's variables", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        events("\u001b[31mError: boom\u001b[0m", `${TOKEN} correct horse`),
      ),
    );
    expect(await post()).toEqual({ status: 200, body: { logState: "ready" } });
    expect(stored()).toEqual([
      expect.objectContaining({
        logState: "ready",
        log: "Error: boom\n[redacted] [redacted]",
      }),
    ]);
  });

  it("says when the host has none, or can't be read", async () => {
    const fetch = vi.fn(async () => events());
    vi.stubGlobal("fetch", fetch);
    expect((await post()).body).toEqual({ logState: "empty" });
    fetch.mockResolvedValue(Response.json({}, { status: 404 }));
    expect((await post()).body).toEqual({ logState: "empty" });
    fetch.mockRejectedValue(new DOMException("", "TimeoutError"));
    expect((await post()).body).toEqual({ logState: "failed" });
  });

  it("stores nothing when it can't tell what to remove", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => events("correct horse")),
    );
    env = "broken";
    expect((await post()).body).toEqual({ logState: "failed" });
    expect(JSON.stringify(stored())).not.toContain("correct horse");
  });

  it("is for the project's owner and failed deploys only", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    mocks.auth.mockResolvedValue({ userId: "u2" });
    expect((await post()).status).toBe(404);
    mocks.auth.mockResolvedValue({ userId: "u1" });
    deployment = { ...deployment, status: "ready" };
    expect((await post()).status).toBe(400);
    deployment = null;
    expect((await post()).status).toBe(404);
    expect(fetch).not.toHaveBeenCalled();
  });
});
