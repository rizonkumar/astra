import { describe, expect, it } from "vitest";

import { api } from "../../convex/_generated/api";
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

type Env = ReturnType<typeof setup>;

const BEFORE = "one\r\ntwo\r\nthree\r\nfour\r\nfive\r\n";
const FINAL = "one\r\nTWO\r\nthree\r\nfour\r\nFIVE\r\n";

/** A finished run that changed lines 2 and 5 of a CRLF file. */
const finishedRun = async (env: Env) => {
  const projectId = await seedProject(env, { "a.txt": BEFORE });
  const conversationId = await seedConversation(env, projectId);
  const replyId = await seedMessage(env, conversationId, projectId, {
    status: "completed",
  });
  const reply = (await getDoc(env, replyId))!;
  const checkpointId = await seedCheckpoint(env, reply, "a.txt", {
    before: BEFORE,
    finalContent: FINAL,
  });
  await writeFile(env, projectId, "a.txt", FINAL);
  return { projectId, replyId, checkpointId };
};

const counts = async (env: Env, replyId: unknown) =>
  (
    await env.asOwner.query(api.checkpoints.listByMessage, {
      messageId: replyId as never,
    })
  ).files[0].hunks;

describe("per-hunk review", () => {
  it("does not count edits made after the run as the agent's", async () => {
    const env = setup();
    const run = await finishedRun(env);
    await writeFile(env, run.projectId, "a.txt", `zero\r\n${FINAL}`);
    expect(await counts(env, run.replyId)).toEqual({
      pending: 2,
      kept: 0,
      undone: 0,
    });
  });

  it("undoes one hunk around the user's edits, keeping CRLF", async () => {
    const env = setup();
    const run = await finishedRun(env);
    await writeFile(env, run.projectId, "a.txt", `zero\r\n${FINAL}`);
    await env.asOwner.mutation(api.checkpoints.undoHunk, {
      checkpointId: run.checkpointId,
      hunkId: 1,
    });
    expect(await readFile(env, run.projectId, "a.txt")).toBe(
      "zero\r\none\r\nTWO\r\nthree\r\nfour\r\nfive\r\n",
    );
    expect(await counts(env, run.replyId)).toEqual({
      pending: 1,
      kept: 0,
      undone: 1,
    });
  });

  it("refuses to undo a hunk whose lines the user changed", async () => {
    const env = setup();
    const run = await finishedRun(env);
    await writeFile(env, run.projectId, "a.txt", FINAL.replace("TWO", "TWO!"));
    await expect(
      env.asOwner.mutation(api.checkpoints.undoHunk, {
        checkpointId: run.checkpointId,
        hunkId: 0,
      }),
    ).rejects.toThrow("You changed these lines");
  });

  it("closes the review once every hunk is kept or undone", async () => {
    const env = setup();
    const run = await finishedRun(env);
    await env.asOwner.mutation(api.checkpoints.keepHunk, {
      checkpointId: run.checkpointId,
      hunkId: 0,
    });
    await env.asOwner.mutation(api.checkpoints.undoHunk, {
      checkpointId: run.checkpointId,
      hunkId: 1,
    });
    const checkpoint = await getDoc(env, run.checkpointId);
    expect(checkpoint?.status).toBe("accepted");
    expect([checkpoint?.keptHunks, checkpoint?.undoneHunks]).toEqual([1, 1]);
  });

  it("Undo all leaves edited hunks and says so", async () => {
    const env = setup();
    const run = await finishedRun(env);
    await writeFile(env, run.projectId, "a.txt", FINAL.replace("TWO", "TWO!"));
    const result = await env.asOwner.mutation(api.checkpoints.revertFile, {
      checkpointId: run.checkpointId,
    });
    expect(result.message).toMatch("You changed these lines");
    expect(await readFile(env, run.projectId, "a.txt")).toBe(
      "one\r\nTWO!\r\nthree\r\nfour\r\nfive\r\n",
    );
    expect((await getDoc(env, run.checkpointId))?.status).toBe("pending");
  });
});
