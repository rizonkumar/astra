import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api, internal } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { aggregateDaily } from "../../convex/lib/usage";
import { seedConversation, seedMessage, seedProject } from "./seed";
import { OWNER, setup, STRANGER } from "./setup";

type Env = ReturnType<typeof setup>;

const KEY = "test-internal-key";
const DAY_MS = 86_400_000;
const START = new Date("2026-06-15T12:00:00Z").getTime();

beforeEach(() => {
  vi.stubEnv("FLINT_CONVEX_INTERNAL_KEY", KEY);
  vi.useFakeTimers();
  vi.setSystemTime(START);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

/** Starts and finishes one run on `modelId` with the given usage. */
const finishRun = async (
  env: Env,
  projectId: Id<"projects">,
  modelId: string,
  usage: { inputTokens: number; outputTokens: number; costUsd?: number },
  conversationId?: Id<"conversations">,
) => {
  const threadId =
    conversationId ?? (await seedConversation(env, projectId, {}));
  const messageId = await seedMessage(env, threadId, projectId, {
    status: "processing",
    runId: "run",
    modelId,
  });
  const finished = await env.t.mutation(api.system.finishMessage, {
    internalKey: KEY,
    messageId,
    runId: "run",
    status: "completed",
    usage,
  });
  expect(finished).toBe(true);
  return { threadId, messageId };
};

const today = () => new Date(Date.now()).toISOString().slice(0, 10);

describe("usage rollups", () => {
  it("sums finished runs per day, model and project", async () => {
    const env = setup();
    const projectId = await seedProject(env);
    await finishRun(env, projectId, "openai:gpt-5.4", {
      inputTokens: 1000,
      outputTokens: 200,
      costUsd: 0.5,
    });
    await finishRun(env, projectId, "openai:gpt-5.4", {
      inputTokens: 3000,
      outputTokens: 800,
      costUsd: 1.25,
    });
    await finishRun(env, projectId, "ollama:llama3.2", {
      inputTokens: 500,
      outputTokens: 100,
      costUsd: 0,
    });
    await finishRun(env, projectId, "groq:some-new-model", {
      inputTokens: 700,
      outputTokens: 70,
    });

    const summary = await env.asOwner.query(api.usage.summary, {});
    expect(summary?.totals).toEqual({
      runs: 4,
      inputTokens: 5200,
      outputTokens: 1170,
      costUsd: 1.75,
      unpricedRuns: 1,
      localRuns: 1,
    });

    const byModel = Object.fromEntries(
      summary!.models.map((row) => [row.modelId, row]),
    );
    expect(byModel["openai:gpt-5.4"]).toMatchObject({ runs: 2, costUsd: 1.75 });
    expect(byModel["ollama:llama3.2"]).toMatchObject({
      runs: 1,
      costUsd: 0,
      localRuns: 1,
    });
    // Unknown price: counted as a run, never as $0 spend.
    expect(byModel["groq:some-new-model"]).toMatchObject({
      runs: 1,
      costUsd: 0,
      unpricedRuns: 1,
    });

    expect(summary!.projects).toHaveLength(1);
    expect(summary!.projects[0]).toMatchObject({
      name: "Test project",
      runs: 4,
    });
    expect(summary!.days.map((row) => row.day)).toEqual(Array(3).fill(today()));

    // One rollup row per day × project × model.
    const rows = await env.t.run((ctx) => ctx.db.query("usageDaily").collect());
    expect(rows).toHaveLength(3);
  });

  it("filters by range and lists the most expensive runs with their threads", async () => {
    const env = setup();
    const projectId = await seedProject(env);
    const old = await finishRun(env, projectId, "openai:gpt-5.5", {
      inputTokens: 1,
      outputTokens: 1,
      costUsd: 9,
    });
    vi.setSystemTime(START + 10 * DAY_MS);
    const recent = await finishRun(env, projectId, "openai:gpt-5.4", {
      inputTokens: 1,
      outputTokens: 1,
      costUsd: 2,
    });
    await finishRun(env, projectId, "ollama:llama3.2", {
      inputTokens: 1,
      outputTokens: 1,
      costUsd: 0,
    });

    const all = await env.asOwner.query(api.usage.summary, {});
    expect(all!.topRuns.map((run) => run.messageId)).toEqual([
      old.messageId,
      recent.messageId,
    ]);
    expect(all!.topRuns[0]).toMatchObject({
      conversationId: old.threadId,
      title: "Thread",
      projectName: "Test project",
    });

    const lastWeek = await env.asOwner.query(api.usage.summary, {
      fromDay: today(),
    });
    expect(lastWeek!.totals).toMatchObject({ runs: 2, costUsd: 2 });
    expect(lastWeek!.topRuns.map((run) => run.messageId)).toEqual([
      recent.messageId,
    ]);
  });

  it("only shows the signed-in user's usage", async () => {
    const env = setup();
    const projectId = await seedProject(env);
    await finishRun(env, projectId, "openai:gpt-5.4", {
      inputTokens: 10,
      outputTokens: 10,
      costUsd: 1,
    });
    expect(await env.t.query(api.usage.summary, {})).toBeNull();
    const theirs = await env.asStranger.query(api.usage.summary, {});
    expect(theirs!.totals.runs).toBe(0);
    expect(theirs!.topRuns).toEqual([]);
  });

  it("rejects malformed days", async () => {
    const env = setup();
    await expect(
      env.asOwner.query(api.usage.summary, { fromDay: "last week" }),
    ).rejects.toThrow(/YYYY-MM-DD/);
  });

  it("backfills runs finished before the rollups, once", async () => {
    const env = setup();
    const projectId = await seedProject(env);
    const threadId = await seedConversation(env, projectId);
    await seedMessage(env, threadId, projectId, {
      modelId: "anthropic:claude-sonnet-5-5",
      completedAt: START - 40 * DAY_MS,
      usage: { inputTokens: 100, outputTokens: 50, costUsd: 0.3 },
    });
    await seedMessage(env, threadId, projectId, { role: "user" });

    expect(await env.t.mutation(internal.usage.backfill, {})).toMatchObject({
      added: 1,
      done: true,
    });
    expect(await env.t.mutation(internal.usage.backfill, {})).toMatchObject({
      added: 0,
    });

    const summary = await env.asOwner.query(api.usage.summary, {});
    expect(summary!.totals).toMatchObject({ runs: 1, costUsd: 0.3 });
    expect(summary!.days[0].day).toBe(
      new Date(START - 40 * DAY_MS).toISOString().slice(0, 10),
    );
  });
});

describe("monthly budget", () => {
  it("is off until set, then reports this month's spend", async () => {
    const env = setup();
    const projectId = await seedProject(env);
    const monthStart = "2026-06-01";
    expect(await env.asOwner.query(api.usage.budget, { monthStart })).toEqual({
      budgetUsd: null,
      spentUsd: 0,
      stopAtBudget: false,
    });

    await env.asOwner.mutation(api.usage.setMonthlyBudget, { budgetUsd: 20 });
    await finishRun(env, projectId, "openai:gpt-5.4", {
      inputTokens: 1,
      outputTokens: 1,
      costUsd: 17,
    });
    // Only priced runs count: local runs are free (even if a cost is
    // reported) and a run with an unknown price adds nothing.
    await finishRun(env, projectId, "ollama:llama3.2", {
      inputTokens: 90_000,
      outputTokens: 9_000,
      costUsd: 0,
    });
    await finishRun(env, projectId, "ollama:qwen3", {
      inputTokens: 90_000,
      outputTokens: 9_000,
      costUsd: 4,
    });
    await finishRun(env, projectId, "groq:some-new-model", {
      inputTokens: 90_000,
      outputTokens: 9_000,
    });
    expect(await env.asOwner.query(api.usage.budget, { monthStart })).toEqual({
      budgetUsd: 20,
      spentUsd: 17,
      stopAtBudget: false,
    });
    // Next month starts from zero.
    expect(
      await env.asOwner.query(api.usage.budget, { monthStart: "2026-07-01" }),
    ).toEqual({ budgetUsd: 20, spentUsd: 0, stopAtBudget: false });

    await env.asOwner.mutation(api.usage.setMonthlyBudget, { budgetUsd: null });
    expect(
      (await env.asOwner.query(api.usage.budget, { monthStart }))?.budgetUsd,
    ).toBeNull();
  });

  it("rejects budgets that are not positive", async () => {
    const env = setup();
    await expect(
      env.asOwner.mutation(api.usage.setMonthlyBudget, { budgetUsd: 0 }),
    ).rejects.toThrow();
    await expect(
      env.asOwner.mutation(api.usage.setMonthlyBudget, { budgetUsd: -5 }),
    ).rejects.toThrow();
  });
});

describe("stopping at the budget", () => {
  const reached = (env: Env) =>
    env.t.query(api.usage.reachedForServer, {
      internalKey: KEY,
      ownerId: OWNER,
    });
  const spend = (env: Env, projectId: Id<"projects">, costUsd: number) =>
    finishRun(env, projectId, "openai:gpt-5.4", {
      inputTokens: 1,
      outputTokens: 1,
      costUsd,
    });
  const running = async (
    env: Env,
    projectId: Id<"projects">,
    costUsd: number,
  ) => {
    const threadId = await seedConversation(env, projectId, {
      status: "processing",
    });
    return seedMessage(env, threadId, projectId, {
      status: "processing",
      userId: OWNER,
      runId: "run",
      modelId: "openai:gpt-5.4",
      startedAt: Date.now(),
      usage: { inputTokens: 1, outputTokens: 1, costUsd },
    });
  };

  it("only stops runs when asked to, at 100%, in the same month", async () => {
    const env = setup();
    const projectId = await seedProject(env);
    await env.asOwner.mutation(api.usage.setMonthlyBudget, { budgetUsd: 10 });
    await spend(env, projectId, 9.99);
    await env.asOwner.mutation(api.usage.setStopAtBudget, { stop: true });
    expect(await reached(env)).toBeNull();
    await spend(env, projectId, 0.01);
    expect(await reached(env)).toEqual({ budgetUsd: 10 });

    await env.asOwner.mutation(api.usage.setStopAtBudget, { stop: false });
    expect(await reached(env)).toBeNull();
    await env.asOwner.mutation(api.usage.setStopAtBudget, { stop: true });
    vi.setSystemTime(START + 20 * DAY_MS);
    expect(await reached(env)).toBeNull();
  });

  it("never stops runs without a budget, or for someone else's spend", async () => {
    const env = setup();
    const projectId = await seedProject(env);
    await env.asOwner.mutation(api.usage.setStopAtBudget, { stop: true });
    await spend(env, projectId, 50);
    expect(await reached(env)).toBeNull();
    await env.asStranger.mutation(api.usage.setMonthlyBudget, { budgetUsd: 1 });
    await env.asStranger.mutation(api.usage.setStopAtBudget, { stop: true });
    expect(
      await env.t.query(api.usage.reachedForServer, {
        internalKey: KEY,
        ownerId: STRANGER,
      }),
    ).toBeNull();
  });

  it("counts what runs in progress have spent, across threads", async () => {
    const env = setup();
    const projectId = await seedProject(env);
    await env.asOwner.mutation(api.usage.setMonthlyBudget, { budgetUsd: 10 });
    await env.asOwner.mutation(api.usage.setStopAtBudget, { stop: true });
    await running(env, projectId, 6);
    expect(await reached(env)).toBeNull();
    await running(env, projectId, 4);
    expect(await reached(env)).toEqual({ budgetUsd: 10 });
  });

  it("counts a stopped, crashed or interrupted run's spend exactly once", async () => {
    const env = setup();
    const projectId = await seedProject(env);
    const total = async () =>
      (await env.asOwner.query(api.usage.summary, {}))!.totals;

    const stopped = await running(env, projectId, 1);
    // Still running: a backfill must not count it early.
    await env.t.mutation(internal.usage.backfill, {});
    expect((await total()).runs).toBe(0);
    for (let i = 0; i < 2; i++) {
      await env.t.mutation(api.system.cancelProcessingMessages, {
        internalKey: KEY,
        messageId: stopped,
      });
    }
    expect(await total()).toMatchObject({ runs: 1, costUsd: 1 });

    const crashed = await running(env, projectId, 2);
    await env.t.mutation(api.system.finishMessage, {
      internalKey: KEY,
      messageId: crashed,
      runId: "run",
      status: "failed",
      error: "Crashed",
    });
    expect(await total()).toMatchObject({ runs: 2, costUsd: 3 });

    await running(env, projectId, 4);
    vi.setSystemTime(START + 60 * 60_000);
    await env.t.mutation(internal.runs.recoverStaleRuns, {});
    vi.advanceTimersByTime(0);
    await env.t.finishInProgressScheduledFunctions();
    expect(await total()).toMatchObject({ runs: 3, costUsd: 7 });
  });

  it("needs the internal key", async () => {
    const env = setup();
    await expect(
      env.t.query(api.usage.reachedForServer, {
        internalKey: "wrong",
        ownerId: OWNER,
      }),
    ).rejects.toThrow();
  });
});

describe("aggregateDaily", () => {
  it("returns zeros for no rows", () => {
    expect(aggregateDaily([]).totals).toEqual({
      runs: 0,
      inputTokens: 0,
      outputTokens: 0,
      costUsd: 0,
      unpricedRuns: 0,
      localRuns: 0,
    });
  });
});
