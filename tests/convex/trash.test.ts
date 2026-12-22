import { describe, expect, it } from "vitest";

import { api, internal } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { TRASH_DAYS } from "../../convex/lib/trashLimits";
import { getDoc, seedConversation, seedMessage, seedProject } from "./seed";
import { setup } from "./setup";

const seed = async () => {
  const env = setup();
  const projectId = await seedProject(env, { "a.ts": "1" });
  const threadId = await seedConversation(env, projectId, {
    status: "processing",
    pinnedAt: 1,
  });
  const messageId = await seedMessage(env, threadId, projectId, {
    status: "processing",
  });
  return { env, projectId, threadId, messageId };
};

type Env = Awaited<ReturnType<typeof seed>>["env"];

/** Every place a thread is listed for its owner. */
const listings = async (env: Env, projectId: Id<"projects">) => {
  const paginationOpts = { numItems: 10, cursor: null };
  const mine = await env.asOwner.query(api.conversations.listMine, {
    paginationOpts,
  });
  const board = await env.asOwner.query(api.threadBoard.board, {});
  const pinned = await env.asOwner.query(api.conversations.listPinned, {});
  const attention = await env.asOwner.query(api.threadBoard.attention, {});
  const byProject = await env.asOwner
    .query(api.conversations.listByProject, { projectId, paginationOpts })
    .then(({ page }) => page)
    .catch(() => []);
  return [mine.page, board, pinned, attention, byProject].map(
    (threads) => threads.length,
  );
};

describe("deleting a thread", () => {
  it("stops it and hides it everywhere until it is restored", async () => {
    const { env, projectId, threadId, messageId } = await seed();
    expect(await listings(env, projectId)).toEqual([1, 1, 1, 1, 1]);

    await env.asOwner.mutation(api.conversations.remove, { id: threadId });
    expect(await listings(env, projectId)).toEqual([0, 0, 0, 0, 0]);
    expect((await getDoc(env, messageId))?.status).toBe("cancelled");
    expect(
      await env.asOwner.query(api.conversations.getById, { id: threadId }),
    ).toBeNull();
    await expect(
      env.asOwner.mutation(api.conversations.rename, {
        id: threadId,
        title: "x",
      }),
    ).rejects.toThrow();

    const { threads } = await env.asOwner.query(api.trash.list, {});
    expect(threads.map(({ _id }) => _id)).toEqual([threadId]);
    await expect(
      env.asStranger.mutation(api.trash.restoreThread, { id: threadId }),
    ).rejects.toThrow();
    await env.asOwner.mutation(api.trash.restoreThread, { id: threadId });
    expect(await listings(env, projectId)).toEqual([1, 1, 1, 1, 1]);
  });
});

describe("deleting a project", () => {
  it("closes every way in, and restoring opens them again", async () => {
    const { env, projectId, threadId } = await seed();
    const token = await env.asOwner.mutation(api.sharing.enable, { projectId });
    const deleted = await seedConversation(env, projectId);
    await env.asOwner.mutation(api.conversations.remove, { id: deleted });

    await env.asOwner.mutation(api.projects.remove, { id: projectId });
    expect(await env.asOwner.query(api.projects.get, {})).toEqual([]);
    expect(await listings(env, projectId)).toEqual([0, 0, 0, 0, 0]);
    expect(await env.t.query(api.sharing.getShared, { token })).toBeNull();
    await expect(
      env.asOwner.query(api.files.getFiles, { projectId }),
    ).rejects.toThrow();
    const trash = await env.asOwner.query(api.trash.list, {});
    expect(trash.projects.map(({ _id }) => _id)).toEqual([projectId]);
    expect(trash.threads).toEqual([]);

    for (const change of [api.trash.restoreProject, api.trash.deleteProject]) {
      await expect(
        env.asStranger.mutation(change, { id: projectId }),
      ).rejects.toThrow();
    }
    await env.asOwner.mutation(api.trash.restoreProject, { id: projectId });
    expect(await env.asOwner.query(api.projects.get, {})).toHaveLength(1);
    expect(await env.t.query(api.sharing.getShared, { token })).not.toBeNull();
    // The thread deleted on its own stays deleted.
    expect(await listings(env, projectId)).toEqual([1, 1, 1, 1, 1]);
    expect((await getDoc(env, threadId))?.ownerId).toBeDefined();
  });
});

it("removes only what was deleted long enough ago", async () => {
  const { env, projectId, threadId } = await seed();
  const recent = await seedConversation(env, projectId);
  const oldProject = await seedProject(env);
  const long = Date.now() - (TRASH_DAYS + 1) * 24 * 60 * 60_000;
  await env.asOwner.mutation(api.conversations.remove, { id: threadId });
  await env.asOwner.mutation(api.conversations.remove, { id: recent });
  await env.asOwner.mutation(api.projects.remove, { id: oldProject });
  await env.t.run(async (ctx) => {
    await ctx.db.patch(threadId, { deletedAt: long });
    await ctx.db.patch(oldProject, { deletedAt: long });
  });
  await env.t.mutation(internal.trash.purge, {});
  await env.t.mutation(internal.trash.removeThread, { id: threadId });
  expect(await getDoc(env, threadId)).toBeNull();
  expect(await getDoc(env, oldProject)).toBeNull();
  expect(await getDoc(env, recent)).not.toBeNull();
  expect(await getDoc(env, projectId)).not.toBeNull();
});
