import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api } from "../../convex/_generated/api";
import { getDoc, seedConversation, seedMessage, seedProject } from "./seed";
import { setup } from "./setup";

const KEY = "test-internal-key";

beforeEach(() => {
  vi.stubEnv("FLINT_CONVEX_INTERNAL_KEY", KEY);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

/** A thread with one running reply under `runId`. */
const runningThread = async (env: ReturnType<typeof setup>) => {
  const projectId = await seedProject(env);
  const conversationId = await seedConversation(env, projectId);
  const messageId = await seedMessage(env, conversationId, projectId, {
    status: "processing",
    runId: "run-1",
    modelId: "ollama:llama3.2:latest",
  });
  return { projectId, conversationId, messageId };
};

describe("context meter data", () => {
  it("records the limit at the start and the last call's tokens after each call", async () => {
    const env = setup();
    const { conversationId, messageId } = await runningThread(env);
    const run = { internalKey: KEY, messageId, runId: "run-1" };

    await env.t.mutation(api.system.updateMessage, {
      ...run,
      started: true,
      contextLimit: 16_384,
    });
    await env.t.mutation(api.system.updateMessage, {
      ...run,
      contextTokens: 3_000,
    });
    // The second call's window replaces the first's; it is not a sum.
    await env.t.mutation(api.system.updateMessage, {
      ...run,
      contextTokens: 4_200,
    });

    const message = await getDoc(env, messageId);
    expect(message?.contextTokens).toBe(4_200);
    expect(message?.contextLimit).toBe(16_384);
    expect(
      await env.asOwner.query(api.conversations.threadContext, {
        conversationId,
      }),
    ).toEqual({
      used: 4_200,
      limit: 16_384,
      modelId: "ollama:llama3.2:latest",
    });
  });

  it("keeps the last value when the run is stopped or fails", async () => {
    const env = setup();
    const { conversationId, messageId } = await runningThread(env);
    const run = { internalKey: KEY, messageId, runId: "run-1" };
    await env.t.mutation(api.system.updateMessage, {
      ...run,
      contextLimit: 200_000,
      contextTokens: 12_000,
    });
    await env.t.mutation(api.system.finishMessage, {
      ...run,
      status: "failed",
      error: "boom",
    });
    // A stale run can't write after it settled.
    expect(
      await env.t.mutation(api.system.updateMessage, {
        ...run,
        contextTokens: 99_999,
      }),
    ).toBe(false);
    expect(
      await env.asOwner.query(api.conversations.threadContext, {
        conversationId,
      }),
    ).toMatchObject({ used: 12_000, limit: 200_000 });
  });

  it("uses the latest reply that has the numbers, and refuses other users", async () => {
    const env = setup();
    const projectId = await seedProject(env);
    const conversationId = await seedConversation(env, projectId);
    expect(
      await env.asOwner.query(api.conversations.threadContext, {
        conversationId,
      }),
    ).toBeNull();

    await seedMessage(env, conversationId, projectId, {
      modelId: "openai:gpt-5",
      contextTokens: 50_000,
      contextLimit: 400_000,
    });
    await seedMessage(env, conversationId, projectId, { role: "user" });
    // A newer reply from before the meter existed has no numbers.
    await seedMessage(env, conversationId, projectId, {});

    expect(
      await env.asOwner.query(api.conversations.threadContext, {
        conversationId,
      }),
    ).toEqual({ used: 50_000, limit: 400_000, modelId: "openai:gpt-5" });
    await expect(
      env.asStranger.query(api.conversations.threadContext, {
        conversationId,
      }),
    ).rejects.toThrow();
  });
});
