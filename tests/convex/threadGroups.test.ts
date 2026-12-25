import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import {
  getDoc,
  seedCommand,
  seedConversation,
  seedMessage,
  seedProject,
} from "./seed";
import { OWNER, setup } from "./setup";

const EDITOR = "user_editor";
type ThreadId = Id<"conversations">;

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const seed = async (count = 3) => {
  const env = setup();
  const projectId = await seedProject(env);
  const token = await env.asOwner.mutation(api.members.createInvite, {
    projectId,
    role: "editor",
  });
  const asEditor = env.t.withIdentity({ subject: EDITOR, name: "Ed" });
  await asEditor.mutation(api.members.accept, { token });
  const ids: ThreadId[] = [];
  for (let n = 0; n < count; n++) {
    ids.push(await seedConversation(env, projectId, { title: `T${n}` }));
  }
  const pinned = async () =>
    (await env.asOwner.query(api.conversations.listPinned, {})).map(
      ({ title }) => title,
    );
  return { env, projectId, asEditor, ids, pinned };
};

describe("several threads at once", () => {
  it("pins them in the order given, and reports only what changed", async () => {
    const { env, ids, pinned } = await seed();
    const { asOwner } = env;
    await asOwner.mutation(api.conversations.setPinned, {
      id: ids[1],
      pinned: true,
    });
    vi.advanceTimersByTime(1_000);
    const result = await asOwner.mutation(api.conversations.setManyPinned, {
      ids: [ids[2], ids[1], ids[0]],
      pinned: true,
    });
    expect(result).toEqual({ changed: [ids[2], ids[0]], rest: [] });
    expect(await pinned()).toEqual(["T2", "T0", "T1"]);

    await asOwner.mutation(api.conversations.setManyPinned, {
      ids: result.changed,
      pinned: false,
    });
    expect(await pinned()).toEqual(["T1"]);
  });

  it("pins no more than the list shows, or none at all", async () => {
    const { env, ids, pinned } = await seed(21);
    await expect(
      env.asOwner.mutation(api.conversations.setManyPinned, {
        ids,
        pinned: true,
      }),
    ).rejects.toThrow("up to 20 threads");
    expect(await pinned()).toEqual([]);
  });

  it("pins no single thread past that either", async () => {
    const { env, ids, pinned } = await seed(21);
    await env.asOwner.mutation(api.conversations.setManyPinned, {
      ids: ids.slice(0, 20),
      pinned: true,
    });
    await expect(
      env.asOwner.mutation(api.conversations.setPinned, {
        id: ids[20],
        pinned: true,
      }),
    ).rejects.toThrow("You can pin up to 20 threads");
    expect(await pinned()).toHaveLength(20);
    expect(await pinned()).toContain("T0");
  });

  it("archives them and says which pins to put back", async () => {
    const { env, ids, pinned } = await seed();
    const { asOwner } = env;
    await asOwner.mutation(api.conversations.setManyPinned, {
      ids: [ids[2], ids[0]],
      pinned: true,
    });
    const result = await asOwner.mutation(api.conversations.setManyArchived, {
      ids,
      archived: true,
    });
    expect(result).toEqual({
      changed: ids,
      unpinned: [ids[2], ids[0]],
      rest: [],
    });
    expect(await pinned()).toEqual([]);
    // Archived ones aren't pinned.
    expect(
      await asOwner.mutation(api.conversations.setManyPinned, {
        ids,
        pinned: true,
      }),
    ).toEqual({ changed: [], rest: [] });

    await asOwner.mutation(api.conversations.setManyArchived, {
      ids: result.changed,
      archived: false,
    });
    await asOwner.mutation(api.conversations.setManyPinned, {
      ids: result.unpinned,
      pinned: true,
    });
    expect(await pinned()).toEqual(["T2", "T0"]);
  });

  it("stops the runs of deleted ones, and brings all of them back", async () => {
    const { env, projectId, ids } = await seed();
    await env.t.run((ctx) => ctx.db.patch(ids[0], { status: "processing" }));
    const messageId = await seedMessage(env, ids[0], projectId, {
      status: "processing",
      userId: OWNER,
    });
    const commandId = await seedCommand(env, { _id: messageId, projectId });
    const result = await env.asOwner.mutation(api.conversations.removeMany, {
      ids: [...ids, ids[0]],
    });
    expect(result).toEqual({ changed: ids, rest: [] });
    expect((await getDoc(env, messageId))?.status).toBe("cancelled");
    expect((await getDoc(env, commandId))?.status).toBe("timed_out");
    expect(await getDoc(env, ids[1])).toMatchObject({ deletedBy: OWNER });

    // Gone by now: skipped, without an error.
    expect(
      await env.asOwner.mutation(api.conversations.removeMany, { ids }),
    ).toEqual({ changed: [], rest: [] });

    const restore = () =>
      env.asOwner.mutation(api.trash.restoreThreads, { ids });
    expect(await restore()).toEqual({ restored: 3, rest: [] });
    expect(await restore()).toEqual({ restored: 0, rest: [] });
    expect((await getDoc(env, ids[1]))?.ownerId).toBe(OWNER);
  });

  it("does a long list in parts, fewer when it has runs to stop", async () => {
    const { env, projectId, ids } = await seed(30);
    const first = await env.asOwner.mutation(
      api.conversations.setManyArchived,
      { ids, archived: true },
    );
    expect(first.changed).toEqual(ids.slice(0, 25));
    expect(first.rest).toEqual(ids.slice(25));

    for (const id of ids.slice(0, 7)) {
      await seedMessage(env, id, projectId, { status: "processing" });
    }
    const removed = await env.asOwner.mutation(api.conversations.removeMany, {
      ids,
    });
    expect(removed.changed).toEqual(ids.slice(0, 5));
    expect(removed.rest).toEqual(ids.slice(5));
  });

  it("changes nothing with one among them that isn't theirs", async () => {
    const { env, projectId, asEditor, ids } = await seed();
    const own = await seedConversation(env, projectId, { ownerId: EDITOR });
    const mixed = [own, ids[0]];
    const calls = [
      () =>
        asEditor.mutation(api.conversations.setManyPinned, {
          ids: mixed,
          pinned: true,
        }),
      () =>
        asEditor.mutation(api.conversations.setManyArchived, {
          ids: mixed,
          archived: true,
        }),
      () => asEditor.mutation(api.conversations.removeMany, { ids: mixed }),
      () =>
        env.asStranger.mutation(api.conversations.removeMany, { ids: mixed }),
    ];
    for (const call of calls) await expect(call()).rejects.toThrow();
    const thread = await getDoc(env, own);
    expect(thread?.pinnedAt).toBeUndefined();
    expect(thread?.archivedAt).toBeUndefined();
    expect(thread?.deletedAt).toBeUndefined();

    // The owner deleted them, so only the owner brings them back.
    await env.asOwner.mutation(api.conversations.removeMany, { ids: mixed });
    await expect(
      asEditor.mutation(api.trash.restoreThreads, { ids: mixed }),
    ).rejects.toThrow("Thread not found");
  });
});

it("leaves archived threads out of a list that asks for that", async () => {
  const { env, projectId, ids } = await seed();
  await env.asOwner.mutation(api.conversations.setArchived, {
    id: ids[1],
    archived: true,
  });
  const titles = async (unarchived?: boolean) =>
    (
      await env.asOwner.query(api.conversations.listByProject, {
        projectId,
        unarchived,
        paginationOpts: { numItems: 10, cursor: null },
      })
    ).page
      .map(({ title }) => title)
      .sort();
  expect(await titles()).toEqual(["T0", "T1", "T2"]);
  expect(await titles(true)).toEqual(["T0", "T2"]);
});
