import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  take: vi.fn(),
  copyThread: vi.fn(),
}));

vi.mock("@clerk/nextjs/server", () => ({ auth: mocks.auth }));
vi.mock("next/headers", () => ({ headers: vi.fn() }));
vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn() }));
vi.mock("@/lib/convex-server", () => ({
  convex: { mutation: (_: unknown, args: unknown) => mocks.take(args) },
  getInternalKey: () => "internal",
}));
vi.mock("@/features/sharing/server/copy-thread", () => ({
  copyThread: mocks.copyThread,
}));

const post = async (body: unknown, headers = {}) => {
  const { POST } = await import("@/app/api/threads/markdown/route");
  return POST(
    new Request("https://flint.test/api/threads/markdown", {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
    }),
  );
};

beforeEach(() => {
  mocks.auth.mockResolvedValue({ userId: "u1" });
  mocks.take.mockResolvedValue(0);
  mocks.copyThread.mockResolvedValue({ title: "T", turns: [] });
});

afterEach(() => vi.resetAllMocks());

describe("/api/threads/markdown", () => {
  it("reads the thread as the signed-in user", async () => {
    const response = await post({ conversationId: "c1" });
    expect(await response.json()).toEqual({ title: "T", turns: [] });
    expect(mocks.copyThread).toHaveBeenCalledWith("u1", "c1");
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
    expect(mocks.copyThread).not.toHaveBeenCalled();
  });
});
