import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api, internal } from "../../convex/_generated/api";
import { seedConversation, seedMessage, seedProject } from "./seed";
import { OWNER, setup, STRANGER } from "./setup";

const KEY = "test-internal-key";

beforeEach(() => vi.stubEnv("FLINT_CONVEX_INTERNAL_KEY", KEY));
afterEach(() => vi.unstubAllEnvs());

const seed = async () => {
  const env = setup();
  const projectId = await seedProject(env);
  const set = (
    host: string | null,
    { ownerId = OWNER, internalKey = KEY } = {},
  ) =>
    env.t.mutation(api.projectDatabases.setForServer, {
      internalKey,
      ownerId,
      projectId,
      connection:
        host === null
          ? null
          : {
              provider: "neon",
              host,
              database: "app",
              encrypted: "v1:iv:cipher:tag",
            },
    });
  const get = (ownerId = OWNER, internalKey = KEY) =>
    env.t.query(api.projectDatabases.getForServer, {
      internalKey,
      ownerId,
      projectId,
    });
  const summary = () =>
    env.asOwner.query(api.projectDatabases.summary, { projectId });
  return { env, projectId, set, get, summary };
};

describe("a project's database", () => {
  it("shows the owner what it is, never the connection", async () => {
    const { env, projectId, set, summary } = await seed();
    expect(await summary()).toBeNull();
    await set("ep-1.neon.tech");
    expect(await summary()).toMatchObject({
      provider: "neon",
      database: "app",
    });
    expect(JSON.stringify(await summary())).not.toContain("cipher");
    await expect(
      env.asStranger.query(api.projectDatabases.summary, { projectId }),
    ).rejects.toThrow();
  });

  it("gives the connection to the owner's runs only", async () => {
    const { set, get } = await seed();
    await set("ep-1.neon.tech");
    expect((await get())?.encrypted).toBe("v1:iv:cipher:tag");
    expect(await get(STRANGER)).toBeNull();
    await expect(get(OWNER, "wrong")).rejects.toThrow();
    await expect(set("x", { ownerId: STRANGER })).rejects.toThrow("not found");
    await expect(set("x", { internalKey: "wrong" })).rejects.toThrow();
  });

  it("is replaced, disconnected, and deleted with the project", async () => {
    const { env, projectId, set, summary } = await seed();
    await set("ep-1.neon.tech");
    await set("ep-2.neon.tech");
    expect((await summary())?.host).toBe("ep-2.neon.tech");
    await set(null);
    expect(await summary()).toBeNull();
    await set("ep-3.neon.tech");
    await env.t.mutation(internal.projects.removeContents, { projectId });
    expect(
      await env.t.run((ctx) => ctx.db.query("projectDatabases").collect()),
    ).toEqual([]);
  });

  it("asks before a change with all of its SQL", async () => {
    const { env, projectId } = await seed();
    const conversationId = await seedConversation(env, projectId);
    const messageId = await seedMessage(env, conversationId, projectId, {
      status: "processing",
      runId: "run_1",
    });
    const sql = "x".repeat(8_000);
    await env.t.mutation(api.mcp.requestApproval, {
      internalKey: KEY,
      messageId,
      runId: "run_1",
      kind: "database",
      server: "Neon · app",
      tool: "Create todos table",
      args: sql,
    });
    const message = await env.t.run((ctx) => ctx.db.get(messageId));
    expect(message?.questions?.approval).toMatchObject({
      kind: "database",
      args: sql,
    });
    expect(message?.questions?.items[0].question).toBe(
      "Change the database: Create todos table?",
    );
  });
});
