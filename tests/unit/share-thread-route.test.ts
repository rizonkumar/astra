import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  take: vi.fn(),
  publishThread: vi.fn(),
}));

vi.mock("@clerk/nextjs/server", () => ({ auth: mocks.auth }));
vi.mock("next/headers", () => ({ headers: vi.fn() }));
vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn() }));
vi.mock("@/lib/convex-server", () => ({
  convex: { mutation: (_: unknown, args: unknown) => mocks.take(args) },
  getInternalKey: () => "internal",
}));
vi.mock("@/features/sharing/server/publish-thread", () => ({
  publishThread: mocks.publishThread,
}));

const post = async (body: unknown, headers = {}) => {
  const { POST } = await import("@/app/api/threads/share/route");
  return POST(
    new Request("https://flint.test/api/threads/share", {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
    }),
  );
};

beforeEach(() => {
  mocks.auth.mockResolvedValue({ userId: "u1" });
  mocks.take.mockResolvedValue(0);
  mocks.publishThread.mockResolvedValue("token");
});

afterEach(() => vi.resetAllMocks());

describe("/api/threads/share", () => {
  it("publishes as the signed-in user and returns the token", async () => {
    const response = await post({ conversationId: "c1" });
    expect(await response.json()).toEqual({ token: "token" });
    expect(mocks.publishThread).toHaveBeenCalledWith("u1", "c1");
    expect(mocks.take).toHaveBeenCalledWith(
      expect.objectContaining({ userId: "u1", name: "share" }),
    );
  });

  it("refuses the signed out, other sites, bad bodies and too many", async () => {
    expect((await post({})).status).toBe(400);
    expect(
      (await post({ conversationId: "c1" }, { "sec-fetch-site": "cross-site" }))
        .status,
    ).toBe(403);
    mocks.take.mockResolvedValueOnce(9);
    expect((await post({ conversationId: "c1" })).status).toBe(429);
    mocks.auth.mockResolvedValueOnce({ userId: null });
    expect((await post({ conversationId: "c1" })).status).toBe(401);
    expect(mocks.publishThread).not.toHaveBeenCalled();
  });
});
