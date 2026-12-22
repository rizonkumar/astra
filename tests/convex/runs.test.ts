import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { internal } from "../../convex/_generated/api";
import { COMMAND_TIMEOUT_MS } from "../../convex/lib/commands";
import {
  ASK_USER_TIMEOUT_MS,
  INTERRUPTED_MESSAGE,
  STALE_RUN_MS,
} from "../../convex/lib/runs";
import {
  getDoc,
  seedCommand,
  seedConversation,
  seedMessage,
  seedProject,
} from "./seed";
import { setup } from "./setup";

const MINUTE = 60_000;
/**
 * Under a frozen clock convex-test still moves each commit forward a little
 * (and creation times with it), so the seeded docs sit a millisecond or so
 * past START. Boundaries are checked this far past the seeded time.
 */
const EPSILON = 10;
const START = new Date("2026-06-01T12:00:00Z").getTime();

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(START);
});

afterEach(() => {
  vi.useRealTimers();
});

/** A project with one thread whose latest reply is still processing. */
const runningReply = async (
  env: ReturnType<typeof setup>,
  fields: Parameters<typeof seedMessage>[3] = {},
) => {
  const projectId = await seedProject(env);
  const conversationId = await seedConversation(env, projectId, {
    status: "processing",
  });
  const messageId = await seedMessage(env, conversationId, projectId, {
    status: "processing",
    startedAt: START,
    lastActivityAt: START,
    ...fields,
  });
  return { projectId, conversationId, messageId };
};

const sweep = async (env: ReturnType<typeof setup>) => {
  const now = Date.now();
  const result = await env.t.mutation(internal.runs.recoverStaleRuns, {});
  // Each stale reply is settled by itself, right after.
  vi.advanceTimersByTime(0);
  await env.t.finishInProgressScheduledFunctions();
  vi.setSystemTime(now);
  return result;
};

describe("runs.recoverStaleRuns", () => {
  it("leaves a reply that is still active alone", async () => {
    const env = setup();
    const { messageId, conversationId } = await runningReply(env);
    vi.setSystemTime(START + STALE_RUN_MS - 1);

    expect(await sweep(env)).toEqual({
      checked: 1,
      interrupted: 0,
      orphaned: 0,
    });
    expect((await getDoc(env, messageId))?.status).toBe("processing");
    expect((await getDoc(env, conversationId))?.status).toBe("processing");
  });

  it("marks a quiet reply interrupted and frees its thread", async () => {
    const env = setup();
    const { messageId, conversationId } = await runningReply(env);
    vi.setSystemTime(START + STALE_RUN_MS + EPSILON);

    expect(await sweep(env)).toMatchObject({ checked: 1, interrupted: 1 });
    expect(await getDoc(env, messageId)).toMatchObject({
      status: "failed",
      errorCode: "interrupted",
      error: INTERRUPTED_MESSAGE,
      completedAt: expect.any(Number),
    });
    expect((await getDoc(env, conversationId))?.status).toBe("failed");
  });

  it("counts the latest of heartbeat, start and creation as activity", async () => {
    const env = setup();
    const { messageId } = await runningReply(env, {
      lastActivityAt: START + 4 * MINUTE,
    });
    vi.setSystemTime(START + STALE_RUN_MS + MINUTE);
    expect((await sweep(env)).interrupted).toBe(0);

    vi.setSystemTime(START + 4 * MINUTE + STALE_RUN_MS);
    expect((await sweep(env)).interrupted).toBe(1);
    expect((await getDoc(env, messageId))?.status).toBe("failed");
  });

  it("does not touch replies that already settled", async () => {
    const env = setup();
    const projectId = await seedProject(env);
    const conversationId = await seedConversation(env, projectId);
    await seedMessage(env, conversationId, projectId, { status: "completed" });
    vi.setSystemTime(START + 10 * STALE_RUN_MS);
    expect(await sweep(env)).toEqual({
      checked: 0,
      interrupted: 0,
      orphaned: 0,
    });
  });

  it("only fails the thread when it is still processing", async () => {
    const env = setup();
    const { conversationId } = await runningReply(env);
    await env.t.run((ctx) =>
      ctx.db.patch(conversationId, { status: "cancelled" }),
    );
    vi.setSystemTime(START + STALE_RUN_MS + EPSILON);
    await sweep(env);
    expect((await getDoc(env, conversationId))?.status).toBe("cancelled");
  });

  describe("askUser allowance", () => {
    const questions = {
      items: [{ question: "Which one?", options: ["A", "B"] }],
    };

    it("waits for the user on an unanswered question", async () => {
      const env = setup();
      await runningReply(env, { questions });
      vi.setSystemTime(START + ASK_USER_TIMEOUT_MS + STALE_RUN_MS - 1);
      expect((await sweep(env)).interrupted).toBe(0);

      vi.setSystemTime(START + ASK_USER_TIMEOUT_MS + STALE_RUN_MS + EPSILON);
      expect((await sweep(env)).interrupted).toBe(1);
    });

    it("gives no extra time once the question is answered", async () => {
      const env = setup();
      await runningReply(env, { questions: { ...questions, answers: ["A"] } });
      vi.setSystemTime(START + STALE_RUN_MS + EPSILON);
      expect((await sweep(env)).interrupted).toBe(1);
    });
  });

  describe("command allowance", () => {
    it("waits while the reply's latest command is open, then times it out", async () => {
      const env = setup();
      const { messageId, projectId } = await runningReply(env);
      const commandId = await seedCommand(
        env,
        { _id: messageId, projectId },
        { status: "running", updatedAt: START },
      );

      vi.setSystemTime(START + COMMAND_TIMEOUT_MS + STALE_RUN_MS - 1);
      expect((await sweep(env)).interrupted).toBe(0);

      vi.setSystemTime(START + COMMAND_TIMEOUT_MS + STALE_RUN_MS + EPSILON);
      expect((await sweep(env)).interrupted).toBe(1);
      expect(await getDoc(env, commandId)).toMatchObject({
        status: "timed_out",
        updatedAt: expect.any(Number),
      });
    });

    it("gives no extra time when the latest command finished", async () => {
      const env = setup();
      const { messageId, projectId } = await runningReply(env);
      const done = await seedCommand(
        env,
        { _id: messageId, projectId },
        { status: "completed" },
      );
      vi.setSystemTime(START + STALE_RUN_MS + EPSILON);
      expect((await sweep(env)).interrupted).toBe(1);
      expect((await getDoc(env, done))?.status).toBe("completed");
    });
  });

  describe("orphaned commands", () => {
    it("times out open commands long after their reply ended", async () => {
      const env = setup();
      const projectId = await seedProject(env);
      const conversationId = await seedConversation(env, projectId);
      const messageId = await seedMessage(env, conversationId, projectId, {
        status: "cancelled",
      });
      const reply = { _id: messageId, projectId };
      const queued = await seedCommand(env, reply, { status: "queued" });
      const running = await seedCommand(env, reply, { status: "running" });
      const recent = await seedCommand(env, reply, {
        status: "running",
        updatedAt: START + COMMAND_TIMEOUT_MS + STALE_RUN_MS + EPSILON,
      });

      vi.setSystemTime(START + COMMAND_TIMEOUT_MS + STALE_RUN_MS + EPSILON);
      expect(await sweep(env)).toEqual({
        checked: 0,
        interrupted: 0,
        orphaned: 2,
      });
      expect((await getDoc(env, queued))?.status).toBe("timed_out");
      expect((await getDoc(env, running))?.status).toBe("timed_out");
      expect((await getDoc(env, recent))?.status).toBe("running");
    });

    it("leaves commands of a reply that is still processing", async () => {
      const env = setup();
      const { messageId, projectId } = await runningReply(env, {
        questions: { items: [{ question: "?", options: [] }] },
      });
      const command = await seedCommand(
        env,
        { _id: messageId, projectId },
        { status: "running", updatedAt: START },
      );
      // Past the command cutoff, but the reply waits on the user.
      vi.setSystemTime(START + COMMAND_TIMEOUT_MS + STALE_RUN_MS + EPSILON);
      expect(await sweep(env)).toMatchObject({ interrupted: 0, orphaned: 0 });
      expect((await getDoc(env, command))?.status).toBe("running");
    });
  });
});
