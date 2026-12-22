import { randomBytes } from "node:crypto";

import { getFunctionName } from "convex/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  mutation: vi.fn(),
  take: vi.fn(),
  requireOwnedProject: vi.fn(),
  query: vi.fn(),
}));

vi.mock("@clerk/nextjs/server", () => ({ auth: mocks.auth }));
vi.mock("next/headers", () => ({ headers: vi.fn() }));
vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn() }));
vi.mock("@/features/source-control/server/github", () => ({
  requireOwnedProject: mocks.requireOwnedProject,
}));
vi.mock("@/lib/convex-server", () => ({
  convex: {
    // The rate limit has a mock of its own, so `mutation` sees what is saved.
    mutation: (fn: never, args: unknown) =>
      getFunctionName(fn) === "rateLimits:take"
        ? mocks.take(args)
        : mocks.mutation(fn, args),
    query: mocks.query,
  },
  getInternalKey: () => "internal",
}));

const put = (env: unknown) =>
  new Request("https://flint.test/api/projects/env", {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ projectId: "p1", env }),
  });
const get = () =>
  new Request("https://flint.test/api/projects/env?projectId=p1");

beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  mocks.auth.mockResolvedValue({ userId: "u1" });
  mocks.take.mockResolvedValue(0);
  mocks.requireOwnedProject.mockResolvedValue({});
  vi.stubEnv("FLINT_ENCRYPTION_KEY", randomBytes(32).toString("base64"));
});

afterEach(() => vi.unstubAllEnvs());

describe("/api/projects/env", () => {
  it("stores the values encrypted and reads them back for the owner", async () => {
    const { GET, PUT } = await import("@/app/api/projects/env/route");
    const env = { API_KEY: "very-secret-value", EMPTY: "" };
    expect((await PUT(put(env))).status).toBe(200);
    const [, saved] = mocks.mutation.mock.calls[0];
    expect(saved).toMatchObject({ ownerId: "u1", names: ["API_KEY", "EMPTY"] });
    expect(JSON.stringify(saved)).not.toContain("very-secret-value");

    mocks.query.mockResolvedValue(saved);
    const response = await GET(get());
    expect(await response.json()).toEqual({ env });
    expect(response.headers.get("cache-control")).toContain("no-store");
  });

  it("needs a signed-in user who owns the project", async () => {
    const { GET, PUT } = await import("@/app/api/projects/env/route");
    const { HttpError } = await import("@/lib/api/route");
    mocks.requireOwnedProject.mockRejectedValue(new HttpError(404, "no"));
    expect((await GET(get())).status).toBe(404);
    expect((await PUT(put({ A: "1" }))).status).toBe(404);
    mocks.auth.mockResolvedValue({ userId: null });
    expect((await GET(get())).status).toBe(401);
    expect(mocks.query).not.toHaveBeenCalled();
    expect(mocks.mutation).not.toHaveBeenCalled();
  });

  it("refuses names and values a process can't take", async () => {
    const { PUT } = await import("@/app/api/projects/env/route");
    for (const env of [
      { "A B": "1" },
      { PATH: "/tmp" },
      { A: "a\0b" },
      { A: "x".repeat(20_000) },
    ]) {
      expect((await PUT(put(env))).status).toBe(400);
    }
    expect(mocks.mutation).not.toHaveBeenCalled();
  });
});
