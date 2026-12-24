import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { seedProject } from "./seed";
import { setup } from "./setup";

const EDITOR = "user_editor";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

type Env = ReturnType<typeof setup>;

const join = async (env: Env, projectId: Id<"projects">) => {
  const token = await env.asOwner.mutation(api.members.createInvite, {
    projectId,
    role: "viewer",
  });
  const client = env.t.withIdentity({ subject: EDITOR, name: "Ed" });
  await client.mutation(api.members.accept, { token });
  return client;
};

const seed = async () => {
  const env = setup();
  const projectId = await seedProject(env);
  const asOther = await join(env, projectId);
  const pin = (as: Env["asOwner"], pinned = true) =>
    as.mutation(api.projectPins.set, { projectId, pinned });
  const rows = () => env.t.run((ctx) => ctx.db.query("projectPins").collect());
  return { env, projectId, asOther, pin, rows };
};

describe("pinned projects", () => {
  it("are each person's own, also of someone who may only view", async () => {
    const { env, projectId, asOther, pin, rows } = await seed();
    await pin(asOther);
    await pin(asOther);
    expect(await asOther.query(api.projectPins.list, {})).toEqual([projectId]);
    expect(await env.asOwner.query(api.projectPins.list, {})).toEqual([]);

    await pin(env.asOwner);
    await pin(asOther, false);
    expect(await asOther.query(api.projectPins.list, {})).toEqual([]);
    expect(await rows()).toHaveLength(1);
  });

  it("are not for projects someone isn't in", async () => {
    const { env, pin, rows } = await seed();
    await expect(pin(env.asStranger)).rejects.toThrow();
    await expect(pin(env.t as unknown as Env["asOwner"])).rejects.toThrow();
    await expect(env.t.query(api.projectPins.list, {})).rejects.toThrow();
    expect(await rows()).toEqual([]);
  });

  it("go with the membership", async () => {
    const { env, projectId, asOther, pin, rows } = await seed();
    await pin(asOther);
    await pin(env.asOwner);
    await asOther.mutation(api.members.leave, { projectId });
    expect((await rows()).map(({ userId }) => userId)).not.toContain(EDITOR);
    expect(await rows()).toHaveLength(1);
  });

  it("wait with a deleted project, and go with it for good", async () => {
    const { env, projectId, asOther, pin, rows } = await seed();
    await pin(asOther);
    await pin(env.asOwner);
    await env.asOwner.mutation(api.projects.remove, { id: projectId });
    await env.asOwner.mutation(api.trash.restoreProject, { id: projectId });
    expect(await rows()).toHaveLength(2);

    await env.asOwner.mutation(api.trash.deleteProject, { id: projectId });
    await env.t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(await rows()).toEqual([]);
  });

  it("have a limit", async () => {
    const { env, projectId, pin } = await seed();
    await env.t.run(async (ctx) => {
      const { name, ownerId, updatedAt } = (await ctx.db.get(projectId))!;
      for (let n = 0; n < 100; n++) {
        await ctx.db.insert("projectPins", {
          projectId: await ctx.db.insert("projects", {
            name,
            ownerId,
            updatedAt,
          }),
          userId: ownerId,
        });
      }
    });
    await expect(pin(env.asOwner)).rejects.toThrow("Unpin one first");
  });
});
