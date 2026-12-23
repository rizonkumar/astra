import { ConvexError } from "convex/values";
import { getFunctionName } from "convex/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { drainQueue } from "@/features/conversations/server/drain-queue";
import { HttpError } from "@/lib/api/route";

import type { Id } from "../../convex/_generated/dataModel";

const mocks = vi.hoisted(() => ({
  mutation: vi.fn(),
  resolveModel: vi.fn(),
  dispatch: vi.fn(),
}));

vi.mock("@/lib/convex-server", () => ({
  getInternalKey: () => "key",
  convex: {
    query: async () => ({ _id: "q", userId: "u", content: "hi" }),
    mutation: mocks.mutation,
  },
}));
vi.mock("@/lib/api/rate-limit", () => ({
  sharedRateLimiter: () => async () => undefined,
}));
vi.mock("@/features/conversations/server/agent-runs", () => ({
  requireConversation: async () => undefined,
}));
vi.mock("@/features/usage/server/budget", () => ({
  requireBudget: async () => undefined,
}));
vi.mock("@/lib/ai", () => ({ resolveModel: mocks.resolveModel }));
vi.mock("@/lib/api/dispatch", () => ({
  dispatchAgentRunOrFail: mocks.dispatch,
}));
// Only `HttpError` is needed from here.
vi.mock("@clerk/nextjs/server", () => ({ auth: vi.fn() }));

const drain = () => drainQueue("c" as Id<"conversations">);
const called = () =>
  mocks.mutation.mock.calls.map(([ref]) => getFunctionName(ref));

beforeEach(() => {
  vi.resetAllMocks();
  mocks.mutation.mockResolvedValue({ assistantMessageId: "m", runId: "r" });
});

describe("draining the queue", () => {
  it.each([
    new HttpError(400, "No key"),
    new HttpError(402, "Budget reached"),
    new ConvexError("Too long"),
  ])("fails the message on a refusal: %s", async (error) => {
    mocks.resolveModel.mockRejectedValue(error);
    expect(await drain()).toBe("refused");
    expect(called()).toEqual(["queue:fail"]);
  });

  it("drops it when they can no longer change the project", async () => {
    mocks.resolveModel.mockRejectedValue(new HttpError(403, "No"));
    expect(await drain()).toBe("refused");
    expect(called()).toEqual(["queue:drop"]);
  });

  it("waits out a rate limit", async () => {
    mocks.resolveModel.mockRejectedValue(new HttpError(429, "Slow down"));
    expect(await drain()).toBe("later");
    expect(called()).toEqual([]);
  });

  it.each([new TypeError("fetch failed"), new HttpError(502, "Down")])(
    "leaves it queued and rethrows to be retried: %s",
    async (error) => {
      mocks.resolveModel.mockRejectedValue(error);
      await expect(drain()).rejects.toBe(error);
      expect(called()).toEqual([]);
    },
  );

  it("doesn't retry once the message is sent", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    mocks.dispatch.mockRejectedValue(new TypeError("fetch failed"));
    expect(await drain()).toBe("sent");
    expect(called()).toEqual(["queue:send"]);
  });
});
