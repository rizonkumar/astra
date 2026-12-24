import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import {
  getDoc,
  readFile,
  seedCheckpoint,
  seedConversation,
  seedMessage,
  seedProject,
  writeFile,
} from "./seed";
import { setup } from "./setup";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

/** A run that edited `a.ts`, created `new/b.ts` and deleted `old/c.txt`. */
const seed = async () => {
  const env = setup();
  const projectId = await seedProject(env, {
    "a.ts": "a1\na2\na3\na4\na5\na6\na7\na8\na9",
    "old/c.txt": "bye",
  });
  const conversationId = await seedConversation(env, projectId);
  const messageId = await seedMessage(env, conversationId, projectId, {
    status: "completed",
  });
  const reply = (await getDoc(env, messageId))!;
  const after = "A1\na2\na3\na4\na5\na6\na7\na8\nA9";
  const edited = await seedCheckpoint(env, reply, "a.ts", {
    before: "a1\na2\na3\na4\na5\na6\na7\na8\na9",
    finalContent: after,
  });
  await writeFile(env, projectId, "a.ts", after);
  await seedCheckpoint(env, reply, "new", {
    existedBefore: false,
    isFolder: true,
  });
  const created = await seedCheckpoint(env, reply, "new/b.ts", {
    existedBefore: false,
    finalContent: "b",
  });
  await writeFile(env, projectId, "new/b.ts", "b");
  await seedCheckpoint(env, reply, "old", { isFolder: true });
  const deleted = await seedCheckpoint(env, reply, "old/c.txt", {
    before: "bye",
    finalContent: null,
  });
  const folder = await env.t.run(async (ctx) => {
    const rows = await ctx.db.query("files").collect();
    return rows.find((row) => row.name === "old")!._id;
  });
  await env.asOwner.mutation(api.files.deleteFile, { id: folder });

  const state = async () => ({
    a: await readFile(env, projectId, "a.ts"),
    b: await readFile(env, projectId, "new/b.ts"),
    c: await readFile(env, projectId, "old/c.txt"),
    statuses: await env.t.run(async (ctx) =>
      (await ctx.db.query("checkpoints").collect()).map((c) => c.status),
    ),
  });
  return { env, projectId, messageId, edited, created, deleted, state };
};

describe("undoing a revert", () => {
  it("brings back a created file whose changes were all undone in the editor", async () => {
    const { env, projectId, created } = await seed();
    await writeFile(env, projectId, "new/b.ts", "");

    const result = await env.asOwner.mutation(api.checkpoints.syncReview, {
      checkpointId: created,
    });
    expect(result?.removed).toBe(true);
    expect(await readFile(env, projectId, "new/b.ts")).toBeNull();

    await env.asOwner.mutation(api.checkpoints.undoRevert, {
      revertId: result!.undoId!,
    });
    expect(await readFile(env, projectId, "new/b.ts")).toBe("b");
  });

  it("restores files and review state after Revert all", async () => {
    const { env, messageId, state } = await seed();
    const before = await state();

    const { undoId } = await env.asOwner.mutation(api.checkpoints.revertRun, {
      messageId,
    });
    expect(await state()).toMatchObject({
      a: "a1\na2\na3\na4\na5\na6\na7\na8\na9",
      b: null,
      c: "bye",
    });
    await expect(
      env.asStranger.mutation(api.checkpoints.undoRevert, {
        revertId: undoId!,
      }),
    ).rejects.toThrow();
    await env.asOwner.mutation(api.checkpoints.undoRevert, {
      revertId: undoId!,
    });
    expect(await state()).toEqual(before);
  });

  it("brings back a created file with its text", async () => {
    const { env, created, state } = await seed();
    const before = await state();
    const { undoId } = await env.asOwner.mutation(api.checkpoints.revertFile, {
      checkpointId: created,
    });
    const trash = (await env.asOwner.query(api.trash.list, {})).files;
    expect(trash.map((file) => file.path)).toContain("new/b.ts");
    await env.asOwner.mutation(api.checkpoints.undoRevert, {
      revertId: undoId!,
    });
    expect(await state()).toEqual(before);
  });

  it("takes single changes back in any order, unless the file changed", async () => {
    const { env, projectId, edited, state } = await seed();
    const undo = (hunkId: number) =>
      env.asOwner.mutation(api.checkpoints.undoHunk, {
        checkpointId: edited,
        hunkId,
      });
    const back = (revertId: Id<"reverts"> | null) =>
      env.asOwner.mutation(api.checkpoints.undoRevert, {
        revertId: revertId!,
      });
    const before = await state();

    const first = await undo(0);
    const second = await undo(1);
    await back(second.undoId);
    await back(first.undoId);
    expect(await state()).toEqual(before);

    const third = await undo(0);
    await writeFile(env, projectId, "a.ts", "mine");
    await expect(back(third.undoId)).rejects.toThrow("changed since");
    expect(await readFile(env, projectId, "a.ts")).toBe("mine");
  });
});
