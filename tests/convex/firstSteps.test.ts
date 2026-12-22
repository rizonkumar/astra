import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api, internal } from "../../convex/_generated/api";
import { OWNER, setup, STRANGER } from "./setup";

const KEY = "test-internal-key";

beforeEach(() => vi.stubEnv("FLINT_CONVEX_INTERNAL_KEY", KEY));
afterEach(() => vi.unstubAllEnvs());

const row = (env: ReturnType<typeof setup>, userId = OWNER) =>
  env.t.run((ctx) =>
    ctx.db
      .query("milestones")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .unique(),
  );

describe("milestones", () => {
  it("notes each step once, for someone who arrived", async () => {
    const env = setup();
    expect(await env.t.query(api.milestones.hasArrived)).toBeNull();
    expect(await env.asOwner.query(api.milestones.hasArrived)).toBe(false);
    await env.asOwner.mutation(api.milestones.arrive);
    expect(await env.asOwner.query(api.milestones.hasArrived)).toBe(true);
    expect((await row(env))?.projectAt).toBeUndefined();

    await env.asOwner.mutation(api.projects.create, { name: "one" });
    const first = (await row(env))?.projectAt;
    expect(first).toBeGreaterThan(0);
    await env.asOwner.mutation(api.projects.create, { name: "two" });
    expect((await row(env))?.projectAt).toBe(first);

    await env.t.mutation(api.settings.upsertKeyForServer, {
      internalKey: KEY,
      ownerId: OWNER,
      provider: "google",
      encryptedKey: "x",
      hint: "1234",
    });
    expect((await row(env))?.keyAt).toBeGreaterThan(0);
  });

  it("counts what someone had before they were counted", async () => {
    const env = setup();
    await env.asOwner.mutation(api.projects.create, { name: "old" });
    await env.asOwner.mutation(api.milestones.arrive);
    const found = (await row(env))!;
    expect(found.projectAt).toBeGreaterThan(0);
    expect(found.joinedAt).toBeLessThanOrEqual(found.projectAt!);
  });

  it("reports how many got to each step", async () => {
    const env = setup();
    await env.asOwner.mutation(api.milestones.arrive);
    await env.asStranger.mutation(api.milestones.arrive);
    await env.asStranger.mutation(api.projects.create, { name: "one" });
    expect(await env.t.query(internal.milestones.report, { days: 7 })).toEqual({
      joined: 2,
      addedKey: 0,
      madeProject: 1,
      gotReply: 0,
    });
  });
});

describe("feedback", () => {
  const message = {
    kind: "problem" as const,
    message: "  The preview is blank  ",
    version: "1.0.0",
  };

  it("keeps the message, and the details only when they are sent", async () => {
    const env = setup();
    await env.asOwner.mutation(api.feedback.send, message);
    await env.asOwner.mutation(api.feedback.send, {
      ...message,
      page: "/projects",
      browser: "Chrome 143 on macOS",
    });
    const [last, first] = await env.t.query(internal.feedback.recent, {});
    expect(first).toMatchObject({
      userId: OWNER,
      message: "The preview is blank",
    });
    expect(first.page).toBeUndefined();
    expect(last.page).toBe("/projects");
  });

  it("refuses visitors, empty or very long messages, and a flood", async () => {
    const env = setup();
    await expect(env.t.mutation(api.feedback.send, message)).rejects.toThrow();
    for (const bad of ["  ", "x".repeat(4_001)]) {
      await expect(
        env.asOwner.mutation(api.feedback.send, { ...message, message: bad }),
      ).rejects.toThrow();
    }
    for (let sent = 0; sent < 10; sent++) {
      await env.asOwner.mutation(api.feedback.send, message);
    }
    await expect(
      env.asOwner.mutation(api.feedback.send, message),
    ).rejects.toThrow(/Try again later/);
  });

  it("goes with the account, like the milestones", async () => {
    vi.useFakeTimers();
    const env = setup();
    for (const who of [env.asOwner, env.asStranger]) {
      await who.mutation(api.milestones.arrive);
      await who.mutation(api.feedback.send, message);
    }
    await env.t.mutation(api.account.eraseForServer, {
      internalKey: KEY,
      userId: OWNER,
    });
    await env.t.finishAllScheduledFunctions(vi.runAllTimers);
    vi.useRealTimers();
    expect(await row(env)).toBeNull();
    expect(await row(env, STRANGER)).not.toBeNull();
    const left = await env.t.query(internal.feedback.recent, {});
    expect(left.map(({ userId }) => userId)).toEqual([STRANGER]);
  });
});
