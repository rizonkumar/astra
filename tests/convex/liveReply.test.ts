import { beforeEach, describe, expect, it, vi } from "vitest";

import { api, internal } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { STALE_RUN_MS } from "../../convex/lib/runs";
import { getDoc, seedConversation, seedMessage, seedProject } from "./seed";
import { OWNER, setup } from "./setup";

const KEY = "test-internal-key";
const RUN = { internalKey: KEY, runId: "run" };

beforeEach(() => {
  vi.stubEnv("FLINT_CONVEX_INTERNAL_KEY", KEY);
});

/** A thread of 30 messages whose last reply is running. */
const longThread = async () => {
  const env = setup();
  const projectId = await seedProject(env);
  const conversationId = await seedConversation(env, projectId, {
    status: "processing",
  });
  for (let i = 0; i < 29; i++) {
    await seedMessage(env, conversationId, projectId, {
      content: "x".repeat(1_000),
      toolActivity: Array.from({ length: 10 }, (_, n) => ({
        tool: "readFiles",
        summary: `Read src/file-${n}.ts`,
        status: "ok" as const,
      })),
    });
  }
  const messageId = await seedMessage(env, conversationId, projectId, {
    status: "processing",
    runId: "run",
  });
  return { env, projectId, conversationId, messageId };
};

const page = (
  { asOwner }: ReturnType<typeof setup>,
  conversationId: Id<"conversations">,
) =>
  asOwner.query(api.conversations.listMessages, {
    conversationId,
    paginationOpts: { numItems: 30, cursor: null },
  });

describe("a streaming reply", () => {
  it("leaves the thread's messages alone on each save", async () => {
    const { env, conversationId, messageId } = await longThread();
    const before = await page(env, conversationId);
    await env.t.mutation(api.system.updateMessage, {
      ...RUN,
      messageId,
      content: "Half a sentence",
    });
    const after = await page(env, conversationId);
    console.log("page bytes", JSON.stringify(after).length);
    expect(after).toEqual(before);
  });

  /** The reply after "Half a sentence" streamed over what it had. */
  const streaming = async () => {
    const thread = await longThread();
    const { env, messageId } = thread;
    await env.t.run((ctx) => ctx.db.patch(messageId, { content: "Old" }));
    await env.t.mutation(api.system.updateMessage, {
      ...RUN,
      messageId,
      content: "Half a sentence",
      reasoning: "Because",
    });
    return thread;
  };
  const liveRows = ({ t }: ReturnType<typeof setup>) =>
    t.run((ctx) => ctx.db.query("liveReplies").collect());

  it("shows its text to people in the project only", async () => {
    const { env, messageId } = await streaming();
    expect(
      await env.asOwner.query(api.conversations.liveReply, { messageId }),
    ).toEqual({ content: "Half a sentence", reasoning: "Because" });
    await expect(
      env.asStranger.query(api.conversations.liveReply, { messageId }),
    ).rejects.toThrow();
    await expect(
      env.t.query(api.conversations.liveReply, { messageId }),
    ).rejects.toThrow();
  });

  it.each([
    [
      "is stopped",
      "cancelled",
      ({ env, conversationId }) =>
        env.t.mutation(api.system.cancelProcessingMessages, {
          internalKey: KEY,
          conversationId,
        }),
    ],
    [
      "fails",
      "failed",
      ({ env, messageId }) =>
        env.t.mutation(api.system.finishMessage, {
          ...RUN,
          messageId,
          status: "failed",
          error: "No.",
        }),
    ],
    [
      "dies",
      "failed",
      async ({ env, messageId }) => {
        vi.useFakeTimers({ now: Date.now() + 2 * STALE_RUN_MS });
        await env.t.mutation(internal.runs.interruptStale, { messageId });
        vi.useRealTimers();
      },
    ],
  ] satisfies [
    string,
    string,
    (thread: Awaited<ReturnType<typeof longThread>>) => Promise<unknown>,
  ][])("keeps its text when the run %s", async (_, status, end) => {
    const thread = await streaming();
    await end(thread);
    expect(await getDoc(thread.env, thread.messageId)).toMatchObject({
      status,
      content: "Half a sentence",
      reasoning: "Because",
    });
    expect(await liveRows(thread.env)).toEqual([]);
  });

  it("ends with the final text, and the reasoning that streamed", async () => {
    const { env, messageId } = await streaming();
    await env.t.mutation(api.system.finishMessage, {
      ...RUN,
      messageId,
      status: "completed",
      content: "A whole sentence.",
    });
    expect(await getDoc(env, messageId)).toMatchObject({
      content: "A whole sentence.",
      reasoning: "Because",
    });
    expect(await liveRows(env)).toEqual([]);
  });

  it("drops the failed call's text on a switch to the backup", async () => {
    const { env, messageId } = await streaming();
    await env.t.mutation(api.system.switchModel, {
      ...RUN,
      messageId,
      to: "openai:gpt-5.4",
      reason: "unavailable",
      content: "Kept.",
      reasoning: "",
    });
    expect(await getDoc(env, messageId)).toMatchObject({ content: "Kept." });
    expect(await liveRows(env)).toEqual([]);
    // Stopped before the backup said anything.
    await env.t.mutation(api.system.updateMessage, { ...RUN, messageId });
    await env.t.mutation(api.system.cancelProcessingMessages, {
      internalKey: KEY,
      messageId,
    });
    expect(await getDoc(env, messageId)).toMatchObject({ content: "Kept." });
  });

  it("starts a retry empty, and shuts the old run out", async () => {
    const { env, messageId } = await streaming();
    await env.t.mutation(api.system.cancelProcessingMessages, {
      internalKey: KEY,
      messageId,
    });
    await env.t.mutation(api.system.resetMessageForRetry, {
      internalKey: KEY,
      messageId,
      userId: OWNER,
    });
    expect(
      await env.t.mutation(api.system.updateMessage, {
        ...RUN,
        messageId,
        content: "From the old run",
      }),
    ).toBe(false);
    expect((await getDoc(env, messageId))?.content).toBe("");
    expect(await liveRows(env)).toEqual([]);
  });

  it("keeps a run alive with heartbeats alone, its own or a helper's", async () => {
    const { env, conversationId, messageId } = await longThread();
    const helper = { ...RUN, messageId, helperId: "h" };
    await env.t.mutation(api.system.startHelper, {
      ...helper,
      title: "Look around",
      kind: "research",
      modelId: "openai:gpt-5.4",
    });
    const before = await page(env, conversationId);
    vi.useFakeTimers({ now: Date.now() + 2 * STALE_RUN_MS });
    try {
      expect(await env.t.mutation(api.system.updateHelper, helper)).toBe(true);
      await env.t.mutation(internal.runs.interruptStale, { messageId });
    } finally {
      vi.useRealTimers();
    }
    expect(await page(env, conversationId)).toEqual(before);
  });

  it("leaves nothing behind when its project is deleted", async () => {
    const { env, projectId } = await streaming();
    for (let i = 0; i < 5; i++) {
      await env.t.mutation(internal.projects.removeContents, { projectId });
    }
    expect(await liveRows(env)).toEqual([]);
  });

  describe("while its model doesn't answer", () => {
    const MODEL = "openai:gpt-5.4";
    const failing = async () => {
      const { env, messageId } = await streaming();
      const update = (fields: { retrying?: string; content?: string }) =>
        env.t.mutation(api.system.updateMessage, {
          ...RUN,
          messageId,
          ...fields,
        });
      const live = () =>
        env.asOwner.query(api.conversations.liveReply, { messageId });
      await update({ retrying: MODEL });
      return { env, messageId, update, live };
    };

    it("says so from the first failure until text comes", async () => {
      const { update, live } = await failing();
      const first = await live();
      expect(first).toMatchObject({
        content: "Half a sentence",
        retrying: { modelId: MODEL, since: expect.any(Number) },
      });
      await new Promise((resolve) => setTimeout(resolve, 5));
      await update({});
      await update({ retrying: MODEL });
      expect((await live())?.retrying).toEqual(first?.retrying);
      await update({ content: "A whole" });
      expect((await live())?.retrying).toBeUndefined();
    });

    it("ends when the helper that waited hears back, or gives up", async () => {
      const { env, messageId, update, live } = await failing();
      const helper = { ...RUN, messageId, helperId: "h" };
      await env.t.mutation(api.system.startHelper, {
        ...helper,
        title: "Look around",
        kind: "research",
        modelId: MODEL,
      });
      await env.t.mutation(api.system.updateHelper, helper);
      expect((await live())?.retrying).toBeDefined();
      await env.t.mutation(api.system.updateHelper, {
        ...helper,
        answered: true,
      });
      expect((await live())?.retrying).toBeUndefined();

      await update({ retrying: MODEL });
      await env.t.mutation(api.system.updateHelper, {
        ...helper,
        status: "failed",
        error: "No.",
      });
      expect((await live())?.retrying).toBeUndefined();
    });
  });
});
