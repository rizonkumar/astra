import { beforeEach, describe, expect, it, vi } from "vitest";

import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { getDoc, seedConversation, seedMessage, seedProject } from "./seed";
import { OWNER, setup } from "./setup";

const KEY = "test-internal-key";
const MAIN = "openai:gpt-5.4";
const CHEAP = "google:gemini-3.8-flash";
const used = (modelId: string, inputTokens: number, costUsd?: number) => ({
  modelId,
  inputTokens,
  outputTokens: 1,
  ...(costUsd !== undefined && { costUsd }),
});

beforeEach(() => {
  vi.stubEnv("FLINT_CONVEX_INTERNAL_KEY", KEY);
});

const running = async () => {
  const env = setup();
  const projectId = await seedProject(env);
  const threadId = await seedConversation(env, projectId);
  const messageId = await seedMessage(env, threadId, projectId, {
    userId: OWNER,
    status: "processing",
    runId: "run",
    modelId: MAIN,
  });
  const run = { internalKey: KEY, messageId, runId: "run" };
  const start = (helperId: string, runId = "run") =>
    env.t.mutation(api.system.startHelper, {
      ...run,
      runId,
      helperId,
      title: `Helper ${helperId}`,
      kind: "research",
      modelId: CHEAP,
    });
  const update = (helperId: string, fields: object) =>
    env.t.mutation(api.system.updateHelper, { ...run, helperId, ...fields });
  const helpers = async () => (await getDoc(env, messageId))?.helpers;
  return { env, threadId, messageId, run, start, update, helpers };
};

const usageByModel = async (env: ReturnType<typeof setup>) => {
  const summary = await env.asOwner.query(api.usage.summary, {});
  return Object.fromEntries(
    summary!.models.map((row) => [row.modelId, [row.inputTokens, row.costUsd]]),
  );
};

describe("a run's helpers", () => {
  it("are each added and counted once, however often a step repeats", async () => {
    const { start, update, helpers } = await running();
    expect(await start("a")).toBe(true);
    expect(await start("a")).toBe(true);
    await start("b");
    await update("a", { steps: 1, usage: used(CHEAP, 10) });
    await update("a", { steps: 1, usage: used(CHEAP, 10) });
    await update("a", { steps: 2, usage: used(CHEAP, 25), modelId: MAIN });
    await update("a", { usage: used(MAIN, 5) });
    await update("a", { status: "completed", result: "Found it" });
    expect(await helpers()).toEqual([
      expect.objectContaining({
        id: "a",
        status: "completed",
        result: "Found it",
        modelId: MAIN,
        steps: 2,
        usage: [used(CHEAP, 25), used(MAIN, 5)],
        completedAt: expect.any(Number),
      }),
      expect.objectContaining({ id: "b", status: "running", usage: [] }),
    ]);
  });

  it("can't be changed by a run that ended or was replaced", async () => {
    const { env, threadId, start, update, helpers } = await running();
    expect(await start("a", "older")).toBe(false);
    await start("a");
    await env.t.mutation(api.system.cancelProcessingMessages, {
      internalKey: KEY,
      conversationId: threadId as Id<"conversations">,
    });
    expect(await update("a", { status: "completed" })).toBe(false);
    expect(await start("b")).toBe(false);
    expect(await helpers()).toHaveLength(1);
  });

  it("count in the run's usage, by model", async () => {
    const { env, run, start, update, threadId } = await running();
    await start("a");
    await start("b");
    await update("a", { usage: used(CHEAP, 10, 0.25) });
    await update("b", { usage: used(MAIN, 20, 0.5) });
    await env.t.mutation(api.system.finishMessage, {
      ...run,
      status: "completed",
      usage: { inputTokens: 100, outputTokens: 1, costUsd: 1 },
    });
    expect(await usageByModel(env)).toEqual({
      [MAIN]: [120, 1.5],
      [CHEAP]: [10, 0.25],
    });
    // The status bar gets what they used, not what they reported.
    const latest = await env.asOwner.query(api.conversations.latestReply, {
      conversationId: threadId,
    });
    expect(latest?.helpers).toEqual([
      { usage: [used(CHEAP, 10, 0.25)] },
      { usage: [used(MAIN, 20, 0.5)] },
    ]);
  });

  it("count once when the run switched to the backup", async () => {
    const { env, run, start, update } = await running();
    await start("a");
    await update("a", { usage: used(MAIN, 10, 0.25) });
    await env.t.mutation(api.system.switchModel, {
      ...run,
      to: CHEAP,
      reason: "no_credit",
      content: "",
      reasoning: "",
      usage: { inputTokens: 5, outputTokens: 1, costUsd: 0.5 },
    });
    await env.t.mutation(api.system.finishMessage, {
      ...run,
      status: "failed",
    });
    expect(await usageByModel(env)).toEqual({ [MAIN]: [15, 0.75] });
  });

  it("count toward the budget while they work, and when stopped", async () => {
    const { env, threadId, start, update } = await running();
    await env.asOwner.mutation(api.usage.setMonthlyBudget, { budgetUsd: 1 });
    await env.asOwner.mutation(api.usage.setStopAtBudget, { stop: true });
    const reached = () =>
      env.t.query(api.usage.reachedForServer, {
        internalKey: KEY,
        ownerId: OWNER,
      });
    await start("a");
    await update("a", { usage: used(CHEAP, 10, 0.5) });
    expect(await reached()).toBeNull();
    await update("a", { usage: used(CHEAP, 30, 1.5) });
    expect(await reached()).toEqual({ budgetUsd: 1 });
    await env.t.mutation(api.system.cancelProcessingMessages, {
      internalKey: KEY,
      conversationId: threadId,
    });
    expect(await usageByModel(env)).toEqual({ [CHEAP]: [30, 1.5] });
    expect(await reached()).toEqual({ budgetUsd: 1 });
  });

  it("are gone when the reply is retried", async () => {
    const { env, run, start, helpers } = await running();
    await start("a");
    await env.t.mutation(api.system.finishMessage, {
      ...run,
      status: "failed",
    });
    await env.t.mutation(api.system.resetMessageForRetry, {
      internalKey: KEY,
      messageId: run.messageId,
      userId: OWNER,
    });
    expect(await helpers()).toBeUndefined();
  });

  it("aren't paid for again in a fork", async () => {
    const { env, run, start, update } = await running();
    await start("a");
    await update("a", { status: "completed", usage: used(CHEAP, 10, 0.25) });
    await env.t.mutation(api.system.finishMessage, {
      ...run,
      status: "completed",
      content: "Done",
    });
    const { thread } = await env.asOwner.action(api.forks.fork, {
      messageId: run.messageId,
    });
    const [copy] = await env.t.run((ctx) =>
      ctx.db
        .query("messages")
        .withIndex("by_conversation", (q) => q.eq("conversationId", thread._id))
        .collect(),
    );
    expect(copy.helpers).toEqual([
      expect.objectContaining({ title: "Helper a", usage: [] }),
    ]);
  });
});

it("saves the helper settings", async () => {
  const { asOwner } = setup();
  const saved = async () => {
    const { helpersEnabled, helperModel } = await asOwner.query(
      api.settings.get,
      {},
    );
    return [helpersEnabled, helperModel];
  };
  expect(await saved()).toEqual([true, null]);
  await asOwner.mutation(api.settings.update, {
    helpersEnabled: false,
    helperModel: CHEAP,
  });
  expect(await saved()).toEqual([false, CHEAP]);
  await expect(
    asOwner.mutation(api.settings.update, { helperModel: "nonsense" }),
  ).rejects.toThrow(/Helper model/);
  await asOwner.mutation(api.settings.update, { helperModel: null });
  expect(await saved()).toEqual([false, null]);
});
