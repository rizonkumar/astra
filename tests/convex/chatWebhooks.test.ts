import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api, internal } from "../../convex/_generated/api";
import type { ChatOutcome } from "../../convex/chatWebhooks";
import type { Id } from "../../convex/_generated/dataModel";
import {
  CLAIM_MS,
  MAX_CHAT_WEBHOOKS,
  NOTICE_BACKOFF_MS,
  NOTICE_TTL_MS,
} from "../../convex/lib/chatWebhooks";
import { STALE_RUN_MS } from "../../convex/lib/runs";
import { seedConversation, seedProject } from "./seed";
import { OWNER, setup, STRANGER } from "./setup";

const KEY = "test-internal-key";
type Env = ReturnType<typeof setup>;

/** Each mutation is a little later than the one before, so times are near. */
const SLACK_MS = 1000;
const near = (time: number) => {
  const [low, high] = [time - SLACK_MS, time + SLACK_MS];
  return expect.toSatisfy(
    (value: unknown) =>
      typeof value === "number" && value >= low && value <= high,
  );
};
const pass = (ms: number) => vi.advanceTimersByTime(ms + SLACK_MS);

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubEnv("FLINT_CONVEX_INTERNAL_KEY", KEY);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

const save = (env: Env, mark = "a", ownerId = OWNER) =>
  env.t.mutation(api.chatWebhooks.saveForServer, {
    internalKey: KEY,
    ownerId,
    name: "",
    address: {
      service: "slack",
      encryptedUrl: `encrypted-${mark}`,
      hint: "1234",
      fingerprint: mark,
    },
  });

const startRun = async (
  env: Env,
  conversationId: Id<"conversations">,
  userId = OWNER,
) => {
  const { assistantMessageId: messageId, runId } = await env.t.mutation(
    api.system.startExchange,
    {
      internalKey: KEY,
      conversationId,
      userId,
      content: "Private prompt",
      mode: "agent",
    },
  );
  return { internalKey: KEY, messageId, runId };
};
const finish = (
  env: Env,
  run: Awaited<ReturnType<typeof startRun>>,
  status: "completed" | "failed" = "completed",
  errorCode?: "budget",
) => env.t.mutation(api.system.finishMessage, { ...run, status, errorCode });
const ask = (env: Env, run: Awaited<ReturnType<typeof startRun>>) =>
  env.t.mutation(api.system.setQuestions, {
    ...run,
    items: [{ question: "Private question?", options: ["A", "B"] }],
  });

const notices = (env: Env) =>
  env.t.run((ctx) => ctx.db.query("chatNotices").collect());
const statuses = async (env: Env) =>
  (await notices(env)).map((notice) => notice.status);
const claim = (env: Env, conversationId: Id<"conversations">) =>
  env.t.mutation(api.chatWebhooks.claim, { internalKey: KEY, conversationId });
const settle = (
  env: Env,
  conversationId: Id<"conversations">,
  noticeId: Id<"chatNotices">,
  outcome: ChatOutcome,
) =>
  env.t.mutation(api.chatWebhooks.settle, {
    internalKey: KEY,
    conversationId,
    results: [{ noticeId, outcome }],
  });
const mine = async (env: Env) =>
  (await env.asOwner.query(api.chatWebhooks.list, {}))[0];

const start = async () => {
  const env = setup();
  const projectId = await seedProject(env);
  const conversationId = await seedConversation(env, projectId, {
    title: "Fix token=abcdef123456",
  });
  return { env, projectId, conversationId };
};

describe("webhooks in Settings", () => {
  it("never shows the address, encrypted or not", async () => {
    const { env } = await start();
    await save(env);
    const listed = await mine(env);
    expect(listed).toMatchObject({
      service: "slack",
      hint: "1234",
      enabled: true,
      runs: "all",
      scope: "all",
    });
    expect(listed.events).toHaveLength(4);
    expect(JSON.stringify(listed)).not.toMatch(/encrypted-a|fingerprint/);
  });

  it("are only their owner's", async () => {
    const { env } = await start();
    const id = await save(env);
    expect(await env.asStranger.query(api.chatWebhooks.list, {})).toEqual([]);
    await expect(
      env.asStranger.mutation(api.chatWebhooks.update, { id, enabled: false }),
    ).rejects.toThrow("no longer exists");
    await expect(
      env.asStranger.mutation(api.chatWebhooks.remove, { id }),
    ).rejects.toThrow("no longer exists");
    await expect(
      env.t.mutation(api.chatWebhooks.saveForServer, {
        internalKey: KEY,
        ownerId: STRANGER,
        id,
        name: "mine now",
      }),
    ).rejects.toThrow("no longer exists");
    await expect(
      env.t.query(api.chatWebhooks.getForServer, {
        internalKey: "wrong",
        ownerId: OWNER,
      }),
    ).rejects.toThrow("Invalid internal key");
    expect(
      await env.t.query(api.chatWebhooks.getForServer, {
        internalKey: KEY,
        ownerId: STRANGER,
        id,
      }),
    ).toEqual([]);
  });

  it("can't be added twice or without end", async () => {
    const { env } = await start();
    await save(env);
    await expect(save(env)).rejects.toThrow("already added");
    for (let i = 1; i < MAX_CHAT_WEBHOOKS; i++) await save(env, `w${i}`);
    await expect(save(env, "more")).rejects.toThrow("at most");
  });

  it("can't be limited to a project of someone else", async () => {
    const { env, projectId } = await start();
    const id = await save(env, "s", STRANGER);
    await expect(
      env.asStranger.mutation(api.chatWebhooks.update, {
        id,
        scope: "projects",
        projectIds: [projectId],
      }),
    ).rejects.toThrow("Project not found");
  });
});

describe("what is queued", () => {
  it("is one notice per event", async () => {
    const { env, conversationId } = await start();
    await save(env);
    const run = await startRun(env, conversationId);
    await ask(env, run);
    // The step that asks can run twice.
    await ask(env, run);
    expect(await statuses(env)).toEqual(["waiting"]);
    await finish(env, run, "failed", "budget");
    await finish(env, run, "failed", "budget");
    // The question is no longer news once the run ended.
    expect(await statuses(env)).toEqual(["budget"]);
    const { notices: claimed } = await claim(env, conversationId);
    expect(claimed.map((notice) => notice.status)).toEqual(["budget"]);
  });

  it("drops a question that was answered before it was sent", async () => {
    const { env, conversationId } = await start();
    await save(env);
    const run = await startRun(env, conversationId);
    await ask(env, run);
    await env.t.mutation(api.system.answerQuestions, {
      internalKey: KEY,
      messageId: run.messageId,
      answers: ["A"],
    });
    expect(await claim(env, conversationId)).toEqual({
      notices: [],
      nextAt: null,
    });
    expect(await notices(env)).toEqual([]);
  });

  it("covers a run whose worker died", async () => {
    const { env, conversationId } = await start();
    await save(env);
    await startRun(env, conversationId);
    vi.advanceTimersByTime(STALE_RUN_MS * 2);
    await env.t.mutation(internal.runs.recoverStaleRuns, {});
    vi.advanceTimersByTime(0);
    await env.t.finishInProgressScheduledFunctions();
    expect(await statuses(env)).toEqual(["failed"]);
  });

  it("follows the chosen events, projects and switch", async () => {
    const { env, projectId, conversationId } = await start();
    const other = await seedProject(env);
    const id = await save(env);
    const update = (patch: object) =>
      env.asOwner.mutation(api.chatWebhooks.update, { id, ...patch });
    const run = async () =>
      finish(env, await startRun(env, conversationId)).then(() =>
        statuses(env),
      );

    await update({ events: ["failed"] });
    expect(await run()).toEqual([]);
    await update({
      events: ["completed"],
      scope: "projects",
      projectIds: [other],
    });
    expect(await run()).toEqual([]);
    await update({ enabled: false, projectIds: [projectId] });
    expect(await run()).toEqual([]);
    await update({ enabled: true });
    expect(await run()).toEqual(["completed"]);
    // Turned off, what waited isn't sent later.
    await update({ enabled: false });
    expect(await notices(env)).toEqual([]);
  });

  it("includes scheduled runs, or is only them", async () => {
    const { env, projectId, conversationId } = await start();
    const id = await save(env);
    const scheduleId = await env.t.run((ctx) =>
      ctx.db.insert("schedules", {
        projectId,
        name: "Nightly",
        prompt: "p",
        every: "day",
        weekday: 0,
        minute: 0,
        timeZone: "UTC",
        openPr: false,
      }),
    );
    const scheduled = await seedConversation(env, projectId, { scheduleId });
    await finish(env, await startRun(env, scheduled));
    expect(await notices(env)).toHaveLength(1);
    await env.asOwner.mutation(api.chatWebhooks.update, {
      id,
      runs: "scheduled",
    });
    await finish(env, await startRun(env, conversationId));
    expect(await notices(env)).toHaveLength(1);
    await finish(env, await startRun(env, scheduled));
    expect(await notices(env)).toHaveLength(2);
  });

  it("goes to whoever started the run, and nobody else", async () => {
    const { env, projectId } = await start();
    await env.t.run((ctx) =>
      ctx.db.insert("projectMembers", {
        projectId,
        userId: STRANGER,
        name: "Member",
        role: "editor",
      }),
    );
    await save(env, "owner");
    await save(env, "member", STRANGER);
    const thread = await seedConversation(env, projectId, {
      ownerId: STRANGER,
    });
    await finish(env, await startRun(env, thread, STRANGER));
    expect((await notices(env)).map((notice) => notice.ownerId)).toEqual([
      STRANGER,
    ]);
    // Out of the project before it was sent: it says nothing any more.
    await env.t.run(async (ctx) => {
      const member = await ctx.db.query("projectMembers").first();
      if (member) await ctx.db.delete(member._id);
    });
    expect((await claim(env, thread)).notices).toEqual([]);
    expect(await notices(env)).toEqual([]);
  });
});

describe("sending", () => {
  const queued = async () => {
    const started = await start();
    const { env, conversationId } = started;
    const id = await save(env);
    await finish(env, await startRun(env, conversationId));
    return { ...started, id };
  };

  it("hands out names only, once", async () => {
    const { env, conversationId } = await queued();
    const first = await claim(env, conversationId);
    expect(first.notices).toMatchObject([
      {
        status: "completed",
        title: "Fix token=[redacted]",
        projectName: "Test project",
        encryptedUrl: "encrypted-a",
      },
    ]);
    expect(JSON.stringify(first)).not.toContain("Private");
    expect((await claim(env, conversationId)).notices).toEqual([]);
    await settle(env, conversationId, first.notices[0].noticeId, {
      kind: "sent",
    });
    expect(await notices(env)).toEqual([]);
    expect(await mine(env)).toMatchObject({
      lastError: null,
      lastSentAt: near(Date.now()),
    });
  });

  it("tries again with longer waits, then gives up", async () => {
    const { env, conversationId } = await queued();
    for (let attempt = 0; attempt <= NOTICE_BACKOFF_MS.length; attempt++) {
      const [notice] = (await claim(env, conversationId)).notices;
      const nextAt = await settle(env, conversationId, notice.noticeId, {
        kind: "retry",
        error: "Slack had a problem (503).",
      });
      const wait = NOTICE_BACKOFF_MS[attempt];
      expect(nextAt).toEqual(
        wait === undefined ? null : near(Date.now() + wait),
      );
      expect((await claim(env, conversationId)).notices).toEqual([]);
      if (wait) pass(wait);
    }
    expect(await notices(env)).toEqual([]);
    expect(await mine(env)).toMatchObject({
      enabled: true,
      lastError:
        "Slack had a problem (503). Flint stopped trying to send that message.",
    });
  });

  it("keeps other messages back as long as a 429 asks", async () => {
    const { env, projectId, conversationId } = await queued();
    const [notice] = (await claim(env, conversationId)).notices;
    const until = await settle(env, conversationId, notice.noticeId, {
      kind: "retry",
      error: "Too many",
      waitMs: 10 * 60_000,
    });
    expect(until).toEqual(near(Date.now() + 10 * 60_000));
    const other = await seedConversation(env, projectId);
    await finish(env, await startRun(env, other));
    expect(await claim(env, other)).toEqual({
      notices: [],
      nextAt: near(until!),
    });
    pass(10 * 60_000);
    expect((await claim(env, other)).notices).toHaveLength(1);
  });

  it("turns a deleted webhook off, until it has a new address", async () => {
    const { env, conversationId, id } = await queued();
    const [notice] = (await claim(env, conversationId)).notices;
    await settle(env, conversationId, notice.noticeId, {
      kind: "gone",
      error: "It was removed.",
    });
    expect(await mine(env)).toMatchObject({
      enabled: false,
      gone: true,
      lastError: "It was removed.",
    });
    await finish(env, await startRun(env, conversationId));
    expect(await notices(env)).toEqual([]);

    await env.t.mutation(api.chatWebhooks.saveForServer, {
      internalKey: KEY,
      ownerId: OWNER,
      id,
      name: "#new",
      address: {
        service: "discord",
        encryptedUrl: "encrypted-b",
        hint: "5678",
        fingerprint: "b",
      },
    });
    expect(await mine(env)).toMatchObject({
      name: "#new",
      service: "discord",
      enabled: true,
      gone: false,
      lastError: null,
    });
  });

  it("doesn't send again what a lost server may have sent", async () => {
    const { env, conversationId } = await queued();
    await claim(env, conversationId);
    const waiting = () =>
      env.t.query(api.chatWebhooks.waiting, {
        internalKey: KEY,
        now: Date.now(),
      });
    expect(await waiting()).toEqual([]);
    pass(CLAIM_MS);
    expect(await waiting()).toEqual([conversationId]);
    expect((await claim(env, conversationId)).notices).toEqual([]);
    expect(await notices(env)).toEqual([]);
    expect((await mine(env)).lastError).toContain("may not have arrived");
  });

  it("drops old news and what the thread no longer has", async () => {
    const { env, projectId, conversationId } = await queued();
    pass(NOTICE_TTL_MS);
    expect(await claim(env, conversationId)).toEqual({
      notices: [],
      nextAt: null,
    });
    const archived = await seedConversation(env, projectId);
    await finish(env, await startRun(env, archived));
    await env.t.run((ctx) =>
      ctx.db.patch(archived, { archivedAt: Date.now() }),
    );
    expect((await claim(env, archived)).notices).toEqual([]);
    expect(await notices(env)).toEqual([]);
  });

  it("goes with the webhook", async () => {
    const { env, id } = await queued();
    await env.asOwner.mutation(api.chatWebhooks.remove, { id });
    expect(await notices(env)).toEqual([]);
    expect(await mine(env)).toBeUndefined();
  });
});
