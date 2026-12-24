import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api } from "../../convex/_generated/api";
import type { TableNames } from "../../convex/_generated/dataModel";
import schema from "../../convex/schema";
import { getDoc, seedConversation, seedMessage, seedProject } from "./seed";
import { OWNER, setup, STRANGER } from "./setup";

const KEY = "test-internal-key";
type Env = ReturnType<typeof setup>;

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubEnv("FLINT_CONVEX_INTERNAL_KEY", KEY);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

const erase = async (env: Env, userId = OWNER) => {
  await env.t.mutation(api.account.eraseForServer, {
    internalKey: KEY,
    userId,
  });
  await env.t.finishAllScheduledFunctions(vi.runAllTimers);
};

/** Tables with a row that mentions someone, or `null` for any row at all. */
const tablesWith = (env: Env, userId: string | null) =>
  env.t.run(async (ctx) => {
    const found: string[] = [];
    for (const table of Object.keys(schema.tables) as TableNames[]) {
      const rows = await ctx.db.query(table).collect();
      if (rows.some((row) => !userId || JSON.stringify(row).includes(userId))) {
        found.push(table);
      }
    }
    return found;
  });

/** One row for the owner in every table that keeps something per person. */
const seedPersonal = (env: Env, projectId: string) =>
  env.t.run(async (ctx) => {
    const id = ctx.db.normalizeId("projects", projectId)!;
    const now = Date.now();
    await ctx.db.insert("userSettings", {
      ownerId: OWNER,
      providerKeys: [
        { provider: "openai", encryptedKey: "x", hint: "1234", updatedAt: now },
      ],
      updatedAt: now,
    });
    await ctx.db.insert("mcpServers", {
      ownerId: OWNER,
      name: "s",
      url: "https://s.test",
      transport: "http",
      headerHints: [],
      enabled: true,
      scope: "all",
      projectIds: [],
      askBeforeRunning: true,
      disabledTools: [],
      createdAt: now,
      updatedAt: now,
    });
    await ctx.db.insert("projectPins", { projectId: id, userId: OWNER });
    await ctx.db.insert("deployTokens", {
      ownerId: OWNER,
      target: "vercel",
      encryptedToken: "x",
      hint: "1234",
      updatedAt: now,
    });
    const webhookId = await ctx.db.insert("chatWebhooks", {
      ownerId: OWNER,
      service: "slack",
      encryptedUrl: "x",
      hint: "1234",
      fingerprint: "f",
      enabled: true,
      events: ["completed"],
      runs: "all",
      scope: "all",
      projectIds: [],
    });
    const conversationId = await ctx.db.insert("conversations", {
      projectId: id,
      ownerId: OWNER,
      title: "t",
      updatedAt: now,
    });
    await ctx.db.insert("chatNotices", {
      ownerId: OWNER,
      webhookId,
      conversationId,
      status: "completed",
      attempts: 0,
      nextAttemptAt: now,
    });
    // Only the notice counts here: it outlives its thread until it is due.
    await ctx.db.delete(conversationId);
    await ctx.db.insert("userSkills", {
      ownerId: OWNER,
      name: "s",
      description: "",
      prompt: "p",
      updatedAt: now,
    });
    await ctx.db.insert("usageDaily", {
      ownerId: OWNER,
      day: "2026-12-22",
      projectId: id,
      modelId: "m",
      runs: 1,
      inputTokens: 1,
      outputTokens: 1,
      costUsd: 0,
      unpricedRuns: 0,
    });
  });

describe("deleting an account", () => {
  it("leaves nothing of someone who worked alone", async () => {
    const env = setup();
    const projectId = await seedProject(env, { "src/a.ts": "secret" });
    const trashed = await seedProject(env, { "b.ts": "1" });
    await env.asOwner.mutation(api.projects.remove, { id: trashed });
    const threadId = await seedConversation(env, projectId);
    // A run in progress adds its usage as it stops.
    await seedMessage(env, threadId, projectId, {
      userId: OWNER,
      status: "processing",
      modelId: "openai:gpt-5.5",
      usage: { inputTokens: 5, outputTokens: 5, costUsd: 1 },
    });
    const storageId = await env.t.run((ctx) =>
      ctx.storage.store(new Blob(["x"])),
    );
    await env.asOwner.mutation(api.files.createBinaryFile, {
      projectId,
      name: "i.png",
      storageId,
    });
    await seedPersonal(env, projectId);

    await erase(env);
    expect(await tablesWith(env, null)).toEqual([]);
    expect(await env.t.run((ctx) => ctx.db.system.get(storageId))).toBeNull();
  });

  it("removes more projects than fit in one step", async () => {
    const env = setup();
    for (let i = 0; i < 45; i++) {
      await env.asOwner.mutation(api.projects.create, { name: `p${i}` });
    }
    await erase(env);
    expect(await tablesWith(env, null)).toEqual([]);
  });

  it("takes someone out of others' projects and leaves their work there", async () => {
    const env = setup();
    // OWNER owns it; the stranger joins, works in it, and goes.
    const projectId = await seedProject(env, { "a.ts": "1" });
    const token = await env.asOwner.mutation(api.members.createInvite, {
      projectId,
      role: "editor",
    });
    await env.asStranger.mutation(api.members.accept, { token });
    await env.asStranger.mutation(api.members.here, { projectId });
    const threadId = await seedConversation(env, projectId, {
      ownerId: STRANGER,
      startedBy: STRANGER,
    });
    const messageId = await seedMessage(env, threadId, projectId, {
      userId: STRANGER,
      status: "processing",
    });
    await seedPersonal(env, projectId);
    const before = await tablesWith(env, OWNER);

    await erase(env, STRANGER);
    // Only the opaque id stays, on the work itself; the name is gone.
    expect(await tablesWith(env, STRANGER)).toEqual([
      "conversations",
      "messages",
    ]);
    expect(await tablesWith(env, "Stranger")).toEqual([]);
    expect(await getDoc(env, messageId)).toMatchObject({ status: "cancelled" });
    const { page } = await env.asOwner.query(api.conversations.listByProject, {
      projectId,
      paginationOpts: { numItems: 10, cursor: null },
    });
    expect(page.map(({ _id }) => _id)).toEqual([threadId]);
    // Nothing of the project's owner was touched.
    expect(await tablesWith(env, OWNER)).toEqual(before);
    await expect(
      env.asStranger.query(api.conversations.listByProject, {
        projectId,
        paginationOpts: { numItems: 10, cursor: null },
      }),
    ).rejects.toThrow();
  });

  it("looks again later for what an open tab still saved", async () => {
    const env = setup();
    await erase(env);
    await env.t.mutation(api.account.eraseLeftoversForServer, {
      internalKey: KEY,
      userId: OWNER,
    });
    await env.asOwner.mutation(api.projects.create, { name: "late" });
    await env.t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(await tablesWith(env, null)).toEqual([]);
  });

  it("is only for the server", async () => {
    const env = setup();
    await seedProject(env);
    for (const run of [
      api.account.eraseForServer,
      api.account.eraseLeftoversForServer,
    ]) {
      await expect(
        env.asOwner.mutation(run, { internalKey: "guess", userId: OWNER }),
      ).rejects.toThrow("Invalid internal key");
    }
    expect(await env.asOwner.query(api.projects.get, {})).toHaveLength(1);
  });
});
