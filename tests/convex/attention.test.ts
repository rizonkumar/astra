import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api } from "../../convex/_generated/api";
import { seedConversation, seedProject } from "./seed";
import { setup } from "./setup";

const KEY = "test-internal-key";

beforeEach(() => vi.stubEnv("FLINT_CONVEX_INTERNAL_KEY", KEY));
afterEach(() => vi.unstubAllEnvs());

describe("threadBoard.attention", () => {
  it("follows a run from running to waiting, answered and finished", async () => {
    const env = setup();
    const projectId = await seedProject(env);
    const conversationId = await seedConversation(env, projectId);
    const status = async () =>
      (await env.asOwner.query(api.threadBoard.attention, {}))[0]?.status;
    // A thread that never ran has nothing to report.
    expect(await status()).toBeUndefined();

    const { assistantMessageId: messageId, runId } = await env.t.mutation(
      api.system.startExchange,
      { internalKey: KEY, conversationId, content: "Hi", mode: "agent" },
    );
    const run = { internalKey: KEY, messageId, runId };
    expect(await status()).toBe("processing");

    await env.t.mutation(api.system.setQuestions, {
      ...run,
      items: [{ question: "Which?", options: ["A", "B"] }],
    });
    expect(await status()).toBe("waiting");
    const answer = () =>
      env.t.mutation(api.system.answerQuestions, {
        internalKey: KEY,
        messageId,
        answers: ["A"],
      });
    await answer();
    expect(await status()).toBe("processing");

    await env.t.mutation(api.mcp.requestApproval, {
      ...run,
      server: "Flint",
      tool: "runCommand",
      args: "npm ci",
      kind: "command",
    });
    expect(await status()).toBe("waiting");
    await env.t.mutation(api.system.finishMessage, {
      ...run,
      status: "completed",
    });
    expect(await status()).toBe("completed");

    // The next run starts clean, not still waiting.
    await env.t.mutation(api.system.startExchange, {
      internalKey: KEY,
      conversationId,
      content: "Again",
      mode: "agent",
    });
    expect(await status()).toBe("processing");
    expect(await env.asStranger.query(api.threadBoard.attention, {})).toEqual(
      [],
    );
    expect(await env.t.query(api.threadBoard.attention, {})).toEqual([]);
  });

  it("tells a run stopped by the budget from one that broke", async () => {
    const env = setup();
    const projectId = await seedProject(env);
    const conversationId = await seedConversation(env, projectId);
    const start = () =>
      env.t.mutation(api.system.startExchange, {
        internalKey: KEY,
        conversationId,
        content: "Hi",
        mode: "agent",
      });
    const { assistantMessageId: messageId, runId } = await start();
    await env.t.mutation(api.system.finishMessage, {
      internalKey: KEY,
      messageId,
      runId,
      status: "failed",
      error: "Budget used up",
      errorCode: "budget",
    });
    const [thread] = await env.asOwner.query(api.threadBoard.attention, {});
    expect(thread.status).toBe("budget");
    const [row] = await env.asOwner.query(api.threadBoard.board, {});
    expect(row).toMatchObject({ state: "budget", settleable: true });

    await start();
    const [next] = await env.asOwner.query(api.threadBoard.attention, {});
    expect(next.status).toBe("processing");
  });
});

describe("threadBoard.activity", () => {
  const start = async (env: ReturnType<typeof setup>, title: string) => {
    const projectId = await seedProject(env);
    const conversationId = await seedConversation(env, projectId, { title });
    const started = await env.t.mutation(api.system.startExchange, {
      internalKey: KEY,
      conversationId,
      content: "Hi",
      mode: "agent",
    });
    const run = {
      internalKey: KEY,
      messageId: started.assistantMessageId,
      runId: started.runId,
    };
    return { projectId, conversationId, run };
  };
  const list = (env: ReturnType<typeof setup>) =>
    env.asOwner.query(api.threadBoard.activity, {});

  it("says what each run came to, newest first", async () => {
    vi.useFakeTimers();
    try {
      const env = setup();
      const done = await start(env, "Done");
      const asks = await start(env, "Asks");
      const runs = await start(env, "Runs");
      expect(await list(env)).toEqual([]);

      vi.advanceTimersByTime(1_000);
      const askedAt = Date.now();
      await env.t.mutation(api.system.setQuestions, {
        ...asks.run,
        items: [{ question: "Which color?", options: ["A", "B"] }],
      });
      vi.advanceTimersByTime(1_000);
      await env.t.mutation(api.system.finishMessage, {
        ...done.run,
        content: "## Added the menu\n\nMore",
        status: "completed",
      });

      const events = await list(env);
      expect(events.map((event) => event.title)).toEqual(["Done", "Asks"]);
      expect(events[0]).toMatchObject({
        status: "completed",
        summary: "Added the menu",
        messageId: done.run.messageId,
        settled: false,
      });
      expect(events[1]).toMatchObject({
        status: "waiting",
        approval: false,
        summary: "Which color?",
        messageId: null,
        at: askedAt,
      });
      expect(events.some(({ _id }) => _id === runs.conversationId)).toBe(false);
      expect(await env.asStranger.query(api.threadBoard.activity, {})).toEqual(
        [],
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it("says nothing about a project the reader can't open", async () => {
    const env = setup();
    const { run, conversationId } = await start(env, "Source");
    await env.t.mutation(api.system.finishMessage, {
      ...run,
      status: "completed",
    });
    expect(await list(env)).toHaveLength(1);
    await env.t.run(async (ctx) => {
      const thread = await ctx.db.get(conversationId);
      await ctx.db.patch(thread!.projectId, { ownerId: "someone-else" });
    });
    expect(await list(env)).toEqual([]);
  });

  it("leaves out a fork that never ran", async () => {
    const env = setup();
    const { run, conversationId } = await start(env, "Source");
    await env.t.mutation(api.system.finishMessage, {
      ...run,
      status: "completed",
    });
    await env.asOwner.action(api.forks.fork, { messageId: run.messageId });
    expect((await list(env)).map(({ _id }) => _id)).toEqual([conversationId]);
  });
});

describe("schedules.failed", () => {
  it("lists the owner's schedules whose last run failed", async () => {
    const env = setup();
    const projectId = await seedProject(env);
    await env.t.run(async (ctx) => {
      const schedule = {
        projectId,
        name: "Nightly",
        prompt: "Check",
        every: "day" as const,
        weekday: 0,
        minute: 0,
        timeZone: "UTC",
        openPr: false,
        lastRunAt: 5,
      };
      await ctx.db.insert("schedules", schedule);
      await ctx.db.insert("schedules", {
        ...schedule,
        name: "Weekly",
        lastError: "No key",
      });
    });
    expect(await env.asOwner.query(api.schedules.failed, {})).toMatchObject([
      { name: "Weekly", error: "No key", at: 5, projectId },
    ]);
    expect(await env.asStranger.query(api.schedules.failed, {})).toEqual([]);
  });
});
