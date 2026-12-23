import { randomBytes } from "node:crypto";

import { getFunctionName } from "convex/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { slackUrl } from "../fixtures/webhooks";

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  mutation: vi.fn(),
  query: vi.fn(),
  post: vi.fn(),
}));

vi.mock("@clerk/nextjs/server", () => ({ auth: mocks.auth }));
vi.mock("next/headers", () => ({ headers: vi.fn() }));
vi.mock("@sentry/nextjs", () => ({
  captureException: vi.fn(),
  suppressTracing: (run: () => unknown) => run(),
}));
vi.mock("@/lib/net/guarded-fetch", () => ({ guardedFetch: mocks.post }));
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

const send = async (path: "webhooks" | "webhooks/test", body: object) => {
  const { POST } =
    path === "webhooks"
      ? await import("@/app/api/settings/webhooks/route")
      : await import("@/app/api/settings/webhooks/test/route");
  const response = await POST(
    new Request(`https://flint.test/api/settings/${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
  );
  return { status: response.status, text: await response.text() };
};
const args = (name: string) =>
  mocks.mutation.mock.calls.find(([called]) => called === name)?.[1];

beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  vi.stubEnv("FLINT_ENCRYPTION_KEY", randomBytes(32).toString("base64"));
  mocks.auth.mockResolvedValue({ userId: "u1" });
  mocks.mutation.mockResolvedValue("w1");
});

describe("saving a webhook", () => {
  it("stores the address encrypted and doesn't send it back", async () => {
    const url = slackUrl();
    const { status, text } = await send("webhooks", { name: "#runs", url });
    expect(status).toBe(200);
    expect(JSON.parse(text)).toEqual({ id: "w1" });
    const saved = args("chatWebhooks:saveForServer");
    expect(saved).toMatchObject({
      ownerId: "u1",
      name: "#runs",
      address: { service: "slack", hint: url.slice(-4) },
    });
    expect(JSON.stringify(saved)).not.toContain(url.slice(-12));
    const { decryptSecret } = await import("@/lib/crypto");
    expect(decryptSecret(saved.address.encryptedUrl)).toBe(url);
  });

  it("refuses other addresses, without repeating them", async () => {
    const url = `https://evil.test/${randomBytes(8).toString("hex")}`;
    const { status, text } = await send("webhooks", { url });
    expect(status).toBe(400);
    expect(text).not.toContain(url);
    expect(mocks.mutation).not.toHaveBeenCalled();
  });

  it("needs a signed-in user and an encryption key", async () => {
    vi.stubEnv("FLINT_ENCRYPTION_KEY", "");
    expect((await send("webhooks", { url: slackUrl() })).status).toBe(503);
    mocks.auth.mockResolvedValue({ userId: null });
    expect((await send("webhooks", { url: slackUrl() })).status).toBe(401);
  });
});

describe("Send a test", () => {
  const saved = async (url: string) => {
    const { encryptSecret } = await import("@/lib/crypto");
    mocks.query.mockResolvedValue([
      { service: "slack", encryptedUrl: encryptSecret(url) },
    ]);
  };

  it("posts once and records how it went", async () => {
    const url = slackUrl();
    await saved(url);
    mocks.post.mockResolvedValue(new Response("ok"));
    const { text } = await send("webhooks/test", { id: "w1" });
    expect(JSON.parse(text)).toEqual({ ok: true });
    expect(mocks.post).toHaveBeenCalledTimes(1);
    expect(mocks.query.mock.calls[0][1]).toMatchObject({
      ownerId: "u1",
      id: "w1",
    });
    expect(args("chatWebhooks:settleTest")).toMatchObject({
      outcome: { kind: "sent" },
    });
  });

  it("says what went wrong, and 404s for a webhook of someone else", async () => {
    const url = slackUrl();
    await saved(url);
    mocks.post.mockResolvedValue(new Response("no_service", { status: 404 }));
    const { text } = await send("webhooks/test", { id: "w1" });
    expect(JSON.parse(text)).toMatchObject({ ok: false });
    expect(text).not.toContain(url.slice(-12));
    mocks.query.mockResolvedValue([]);
    expect((await send("webhooks/test", { id: "w2" })).status).toBe(404);
  });
});

describe("delivering a thread's notices", () => {
  it("sends each with a link and settles them", async () => {
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://flint.test");
    const { encryptSecret } = await import("@/lib/crypto");
    mocks.mutation.mockImplementation((name: string) =>
      name === "chatWebhooks:claim"
        ? {
            notices: [
              {
                noticeId: "n1",
                encryptedUrl: encryptSecret(slackUrl()),
                status: "waiting",
                title: "Fix it",
                projectName: "shop",
                projectId: "p1",
              },
              {
                noticeId: "n2",
                encryptedUrl: "unreadable",
                status: "waiting",
                title: "Fix it",
                projectName: "shop",
                projectId: "p1",
              },
            ],
            nextAt: null,
          }
        : 123,
    );
    mocks.post.mockResolvedValue(new Response("ok"));
    const { deliverDueNotices } =
      await import("@/features/notifications/server/chat-webhooks");
    expect(await deliverDueNotices("t1" as never)).toBe(123);
    expect(mocks.post.mock.calls[0][1].body).toContain(
      "https://flint.test/agent/p1?thread=t1",
    );
    expect(args("chatWebhooks:settle").results).toMatchObject([
      { noticeId: "n1", outcome: { kind: "sent" } },
      { noticeId: "n2", outcome: { kind: "failed" } },
    ]);
  });
});
