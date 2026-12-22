import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { getFunctionName } from "convex/server";

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  deleteUser: vi.fn(),
  mutation: vi.fn(),
}));

vi.mock("@clerk/nextjs/server", () => ({
  auth: mocks.auth,
  clerkClient: async () => ({ users: { deleteUser: mocks.deleteUser } }),
}));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
}));
vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn() }));
vi.mock("@/lib/convex-server", () => ({
  convex: { mutation: mocks.mutation },
  getInternalKey: () => "internal",
}));

const send = async (body: unknown, headers: HeadersInit = {}) => {
  const { DELETE } = await import("@/app/api/account/route");
  return DELETE(
    new Request("https://flint.test/api/account", {
      method: "DELETE",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
    }),
  );
};
const confirm = "delete my account";

/** The Convex functions called, without the rate limit, and Clerk's delete. */
let steps: string[] = [];

beforeEach(() => {
  steps = [];
  vi.clearAllMocks();
  mocks.auth.mockResolvedValue({ userId: "u1" });
  mocks.mutation.mockImplementation(async (fn, args) => {
    const name = getFunctionName(fn);
    if (name === "rateLimits:take") return 0;
    expect(args).toEqual({ internalKey: "internal", userId: "u1" });
    steps.push(name);
  });
  mocks.deleteUser.mockImplementation(async (id: string) => {
    steps.push(`clerk:${id}`);
  });
});
afterEach(() => vi.unstubAllEnvs());

describe("DELETE /api/account", () => {
  it("deletes the data, then the account, then looks for leftovers", async () => {
    expect((await send({ confirm })).status).toBe(200);
    expect(steps).toEqual([
      "account:eraseForServer",
      "clerk:u1",
      "account:eraseLeftoversForServer",
    ]);
  });

  it("needs the typed words, a session and this site", async () => {
    expect((await send({})).status).toBe(400);
    expect((await send({ confirm: "yes" })).status).toBe(400);
    expect(
      (await send({ confirm }, { "sec-fetch-site": "cross-site" })).status,
    ).toBe(403);
    mocks.auth.mockResolvedValue({ userId: null });
    expect((await send({ confirm })).status).toBe(401);
    expect(steps).toEqual([]);
  });

  it("keeps the account when the data couldn't be deleted", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    mocks.mutation.mockImplementation(async (fn) => {
      if (getFunctionName(fn) === "rateLimits:take") return 0;
      throw new Error("down");
    });
    expect((await send({ confirm })).status).toBe(500);
    expect(mocks.deleteUser).not.toHaveBeenCalled();
  });

  it("says so when only the sign-in account is left", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    mocks.deleteUser.mockRejectedValue(new Error("clerk is down"));
    const response = await send({ confirm });
    expect(response.status).toBe(502);
    expect((await response.json()).error).toContain("Try again");
    // They may go on using it, so no second look that would delete more.
    expect(steps).toEqual(["account:eraseForServer"]);
  });

  it("answers a flood with 429", async () => {
    mocks.mutation.mockResolvedValue(12);
    const response = await send({ confirm });
    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("12");
    expect(mocks.deleteUser).not.toHaveBeenCalled();
  });

  it("has no Clerk account to delete in local mode", async () => {
    vi.stubEnv("FLINT_DEV_AUTH", "1");
    vi.stubEnv("NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY", "");
    vi.stubEnv("CLERK_SECRET_KEY", "");
    mocks.mutation.mockResolvedValue(0);
    expect((await send({ confirm })).status).toBe(200);
    expect(mocks.deleteUser).not.toHaveBeenCalled();
  });
});
