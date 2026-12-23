import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api, internal } from "../../convex/_generated/api";
import { MAX_SUBSCRIPTIONS } from "../../convex/push";
import { seedConversation, seedProject } from "./seed";
import { OWNER, setup, STRANGER } from "./setup";

const KEY = "test-internal-key";

beforeEach(() => {
  vi.stubEnv("FLINT_CONVEX_INTERNAL_KEY", KEY);
  vi.stubEnv("VAPID_PUBLIC_KEY", "public");
  vi.stubEnv("VAPID_PRIVATE_KEY", "private");
});
afterEach(() => vi.unstubAllEnvs());

const browser = (name: string) => ({
  endpoint: `https://fcm.googleapis.com/fcm/send/${name}`,
  p256dh: "B".repeat(87),
  auth: "a".repeat(22),
});

const rows = ({ t }: ReturnType<typeof setup>) =>
  t.run((ctx) => ctx.db.query("pushSubscriptions").collect());

const scheduled = ({ t }: ReturnType<typeof setup>) =>
  t.run(async (ctx) =>
    (await ctx.db.system.query("_scheduled_functions").collect())
      .filter((job) => job.name.startsWith("pushSend"))
      .map((job) => (job.args[0] as { status: string }).status),
  );

describe("push subscriptions", () => {
  it("says whether push is set up", async () => {
    const { asOwner } = setup();
    expect(await asOwner.query(api.push.publicKey, {})).toBe("public");
    vi.stubEnv("VAPID_PRIVATE_KEY", "");
    expect(await asOwner.query(api.push.publicKey, {})).toBeNull();
  });

  it("keeps one row per browser, for whoever is signed in there", async () => {
    const env = setup();
    await env.asOwner.mutation(api.push.subscribe, browser("a"));
    await env.asOwner.mutation(api.push.subscribe, browser("a"));
    expect(await rows(env)).toHaveLength(1);
    await env.asStranger.mutation(api.push.subscribe, browser("a"));
    expect((await rows(env)).map((row) => row.ownerId)).toEqual([STRANGER]);
    // Signed out, the browser can still have itself forgotten.
    await env.t.mutation(api.push.unsubscribe, {
      endpoint: browser("a").endpoint,
    });
    expect(await rows(env)).toEqual([]);
  });

  it("refuses the signed out and addresses that aren't a push service", async () => {
    const env = setup();
    await expect(
      env.t.mutation(api.push.subscribe, browser("a")),
    ).rejects.toThrow("Unauthorized");
    await expect(
      env.asOwner.mutation(api.push.subscribe, {
        ...browser("a"),
        endpoint: "https://169.254.169.254/latest",
      }),
    ).rejects.toThrow("isn't supported");
  });

  it("drops the oldest browser over the limit", async () => {
    const env = setup();
    for (let i = 0; i <= MAX_SUBSCRIPTIONS; i++) {
      await env.asOwner.mutation(api.push.subscribe, browser(`b${i}`));
    }
    const endpoints = (await rows(env)).map((row) => row.endpoint);
    expect(endpoints).toHaveLength(MAX_SUBSCRIPTIONS);
    expect(endpoints).not.toContain(browser("b0").endpoint);
  });

  it("removes dead ones and goes with the account", async () => {
    const env = setup();
    await env.asOwner.mutation(api.push.subscribe, browser("a"));
    await env.asOwner.mutation(api.push.subscribe, browser("b"));
    await env.t.mutation(internal.push.removeDead, {
      endpoints: [browser("a").endpoint],
    });
    expect(await rows(env)).toHaveLength(1);
    await env.t.mutation(api.account.eraseForServer, {
      internalKey: KEY,
      userId: OWNER,
    });
    expect(await rows(env)).toEqual([]);
  });
});

describe("pushes about a run", () => {
  const start = async (subscribe = true) => {
    // Scheduled sends stay queued: they would reach a real push service.
    vi.useFakeTimers();
    const env = setup();
    const projectId = await seedProject(env);
    const conversationId = await seedConversation(env, projectId, {
      title: "Fix token=abcdef123456",
    });
    if (subscribe) {
      await env.asOwner.mutation(api.push.subscribe, browser("a"));
    }
    const { assistantMessageId: messageId, runId } = await env.t.mutation(
      api.system.startExchange,
      { internalKey: KEY, conversationId, content: "Secret", mode: "agent" },
    );
    const run = { internalKey: KEY, messageId, runId };
    return { env, conversationId, run };
  };
  afterEach(() => vi.useRealTimers());

  it("goes out when a run asks and when it ends", async () => {
    const { env, run } = await start();
    await env.t.mutation(api.system.setQuestions, {
      ...run,
      items: [{ question: "Which?", options: ["A"] }],
    });
    await env.t.mutation(api.system.finishMessage, {
      ...run,
      status: "failed",
      errorCode: "budget",
    });
    expect(await scheduled(env)).toEqual(["waiting", "budget"]);
  });

  it("isn't scheduled without a subscribed browser", async () => {
    const { env, run } = await start(false);
    await env.t.mutation(api.system.finishMessage, {
      ...run,
      status: "completed",
    });
    expect(await scheduled(env)).toEqual([]);
  });

  it("carries the thread's name and what happened, and no more", async () => {
    const { env, conversationId } = await start();
    const send = await env.t.query(internal.push.forSend, {
      conversationId,
      status: "completed",
    });
    expect(send?.subscriptions).toHaveLength(1);
    expect(send?.payload).toMatchObject({
      title: "Fix token=[redacted]",
      body: "Finished",
      tag: `flint-${conversationId}`,
    });
    expect(JSON.stringify(send?.payload)).not.toContain("Secret");
    // A question answered meanwhile is no longer news.
    expect(
      await env.t.query(internal.push.forSend, {
        conversationId,
        status: "waiting",
      }),
    ).toBeNull();
  });
});
