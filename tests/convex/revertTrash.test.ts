import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api } from "../../convex/_generated/api";
import { trashTree } from "../../convex/lib/fileTrash";
import {
  getDoc,
  readFile,
  seedCheckpoint,
  seedConversation,
  seedMessage,
  seedProject,
  writeFile,
} from "./seed";
import { OWNER, setup } from "./setup";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const run = async (files: Record<string, string>) => {
  const env = setup();
  const projectId = await seedProject(env, files);
  const conversationId = await seedConversation(env, projectId);
  const messageId = await seedMessage(env, conversationId, projectId);
  const reply = (await getDoc(env, messageId))!;
  const trashed = () =>
    env.t.run((ctx) => ctx.db.query("trashedFiles").collect());
  return { env, projectId, messageId, reply, trashed };
};

describe("reverting a run", () => {
  it("leaves a file the user deleted in Recently deleted", async () => {
    const { env, projectId, messageId, reply, trashed } = await run({
      "a.ts": "the user's own text",
    });
    await seedCheckpoint(env, reply, "a.ts", {
      before: "before the run",
      finalContent: "the user's own text",
    });
    const fileId = await env.t.run(
      async (ctx) => (await ctx.db.query("files").collect())[0]._id,
    );
    await env.asOwner.mutation(api.files.deleteFile, { id: fileId });

    await env.asOwner.mutation(api.checkpoints.revertRun, { messageId });

    expect(await readFile(env, projectId, "a.ts")).toBe("before the run");
    expect(await trashed()).toMatchObject([
      { path: "a.ts", content: "the user's own text" },
    ]);
  });

  it("takes back what the run deleted, again after an undo", async () => {
    const { env, projectId, messageId, reply, trashed } = await run({
      "a.ts": "gone",
    });
    await seedCheckpoint(env, reply, "a.ts", {
      before: "gone",
      finalContent: null,
    });
    await env.t.run(async (ctx) => {
      const file = (await ctx.db.query("files").collect())[0];
      await trashTree(ctx, file, OWNER, messageId);
    });

    const { undoId } = await env.asOwner.mutation(api.checkpoints.revertRun, {
      messageId,
    });
    expect(await readFile(env, projectId, "a.ts")).toBe("gone");
    expect(await trashed()).toEqual([]);

    await env.asOwner.mutation(api.checkpoints.undoRevert, {
      revertId: undoId!,
    });
    await env.asOwner.mutation(api.checkpoints.revertRun, { messageId });
    expect(await trashed()).toEqual([]);
  });

  it("keeps no undo log for a revert too large to write twice", async () => {
    const { env, projectId, messageId, reply } = await run({});
    const big = "x".repeat(800_000);
    // Past 4 MB between the text now and the text to put back.
    for (const name of ["a", "b", "c"]) {
      await writeFile(env, projectId, name, `${big}new`);
      await seedCheckpoint(env, reply, name, { before: big });
    }
    const fits = () =>
      env.asOwner.query(api.checkpoints.canUndoRevertRun, { messageId });
    expect(await fits()).toBe(false);

    const result = await env.asOwner.mutation(api.checkpoints.revertRun, {
      messageId,
    });

    expect(result).toMatchObject({ undoId: null, tooLarge: true });
    expect(await readFile(env, projectId, "a")).toBe(big);
    expect(
      await env.t.run((ctx) => ctx.db.query("revertSteps").collect()),
    ).toEqual([]);
  });
});
