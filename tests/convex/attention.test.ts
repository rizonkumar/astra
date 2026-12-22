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
