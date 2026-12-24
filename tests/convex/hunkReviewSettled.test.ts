import { describe, expect, it } from "vitest";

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

type Env = ReturnType<typeof setup>;

/** A finished run over `before` that left `final`, now in the file. */
const finishedRun = async (
  env: Env,
  before: string,
  final: string,
  fields: Record<string, unknown> = {},
) => {
  const projectId = await seedProject(env, { "a.txt": before });
  const conversationId = await seedConversation(env, projectId);
  const replyId = await seedMessage(env, conversationId, projectId, {
    status: "completed",
  });
  const reply = (await getDoc(env, replyId))!;
  const checkpointId = await seedCheckpoint(env, reply, "a.txt", {
    before,
    finalContent: final,
    ...fields,
  });
  await writeFile(env, projectId, "a.txt", final);
  return { projectId, checkpointId, reply };
};

const hunk = (checkpointId: Id<"checkpoints">, hunkId: number) => ({
  checkpointId,
  hunkId,
});

describe("mixed line endings", () => {
  it("keeps each line's own ending when a hunk is undone", async () => {
    const env = setup();
    const before = "one\r\ntwo\nthree\r\nfour\n";
    const final = "one\r\nTWO\nthree\r\nFOUR\n";
    const run = await finishedRun(env, before, final);
    await env.asOwner.mutation(
      api.checkpoints.undoHunk,
      hunk(run.checkpointId, 1),
    );
    expect(await readFile(env, run.projectId, "a.txt")).toBe(
      "one\r\nTWO\nthree\r\nfour\n",
    );
    await env.asOwner.mutation(
      api.checkpoints.undoHunk,
      hunk(run.checkpointId, 0),
    );
    expect(await readFile(env, run.projectId, "a.txt")).toBe(before);
  });

  it("brings back a line the run deleted with the ending it had", async () => {
    const env = setup();
    const before = "a\r\nb\nc\r\n";
    const final = "a\r\nc\r\n";
    const run = await finishedRun(env, before, final);
    await env.asOwner.mutation(
      api.checkpoints.undoHunk,
      hunk(run.checkpointId, 0),
    );
    expect(await readFile(env, run.projectId, "a.txt")).toBe(before);
  });
});

describe("settled review in the diff", () => {
  it("reports the kept hunk ids of a closed review", async () => {
    const env = setup();
    const run = await finishedRun(env, "a\nb\nc\nd\n", "a\nB\nc\nD\n");
    await env.asOwner.mutation(
      api.checkpoints.keepHunk,
      hunk(run.checkpointId, 0),
    );
    await env.asOwner.mutation(
      api.checkpoints.undoHunk,
      hunk(run.checkpointId, 1),
    );
    const diff = await env.asOwner.query(api.checkpoints.getDiff, {
      checkpointId: run.checkpointId,
    });
    expect(diff.status).toBe("accepted");
    expect(diff.keptIds).toEqual([0]);
    expect([diff.kept, diff.undone]).toEqual([1, 1]);
  });

  it("has no kept ids for a review closed before they were recorded", async () => {
    const env = setup();
    const run = await finishedRun(env, "a\nb\n", "a\nB\n", {
      status: "accepted",
    });
    const diff = await env.asOwner.query(api.checkpoints.getDiff, {
      checkpointId: run.checkpointId,
    });
    expect(diff.keptIds).toBeNull();
  });
});

describe("reopenReview", () => {
  const BEFORE = "a\nb\nc\nd\n";
  const FINAL = "a\nB\nc\nD\n";

  /** Keeps hunk 0 and undoes hunk 1, which closes the review. */
  const settled = async (env: Env) => {
    const run = await finishedRun(env, BEFORE, FINAL);
    await env.asOwner.mutation(
      api.checkpoints.keepHunk,
      hunk(run.checkpointId, 0),
    );
    await env.asOwner.mutation(
      api.checkpoints.undoHunk,
      hunk(run.checkpointId, 1),
    );
    expect((await getDoc(env, run.checkpointId))?.status).toBe("accepted");
    return run;
  };

  it("reopens when ⌘Z brought an undone hunk back", async () => {
    const env = setup();
    const run = await settled(env);
    await writeFile(env, run.projectId, "a.txt", FINAL);
    const reopened = await env.asOwner.mutation(api.checkpoints.reopenReview, {
      checkpointId: run.checkpointId,
    });
    expect(reopened).toBe(true);
    const checkpoint = await getDoc(env, run.checkpointId);
    expect(checkpoint?.status).toBe("pending");
    expect(checkpoint?.keptIds).toEqual([0]);
    expect(checkpoint?.keptHunks).toBeUndefined();

    const files = await env.asOwner.query(api.checkpoints.pendingFiles, {
      projectId: run.projectId,
    });
    expect(files.map((file) => file.path)).toEqual(["a.txt"]);
  });

  it("stays closed while every change is kept or undone", async () => {
    const env = setup();
    const run = await settled(env);
    expect(
      await env.asOwner.mutation(api.checkpoints.reopenReview, {
        checkpointId: run.checkpointId,
      }),
    ).toBe(false);
    expect((await getDoc(env, run.checkpointId))?.status).toBe("accepted");
  });

  it("stays closed when the user typed over the undone lines", async () => {
    const env = setup();
    const run = await settled(env);
    await writeFile(env, run.projectId, "a.txt", "a\nB\nc\nd!\n");
    expect(
      await env.asOwner.mutation(api.checkpoints.reopenReview, {
        checkpointId: run.checkpointId,
      }),
    ).toBe(false);
  });

  it("reopens a review closed by undoing every hunk", async () => {
    const env = setup();
    const run = await finishedRun(env, BEFORE, FINAL);
    await env.asOwner.mutation(api.checkpoints.revertFile, {
      checkpointId: run.checkpointId,
    });
    expect(await readFile(env, run.projectId, "a.txt")).toBe(BEFORE);
    await writeFile(env, run.projectId, "a.txt", FINAL);
    expect(
      await env.asOwner.mutation(api.checkpoints.reopenReview, {
        checkpointId: run.checkpointId,
      }),
    ).toBe(true);
  });

  it("reopens every run whose changes one ⌘Z brought back", async () => {
    const env = setup();
    const first = await finishedRun(env, BEFORE, "a\nB\nc\nd\n");
    const second = await seedCheckpoint(env, first.reply, "a.txt", {
      before: "a\nB\nc\nd\n",
      finalContent: FINAL,
    });
    await writeFile(env, first.projectId, "a.txt", FINAL);
    for (const checkpointId of [second, first.checkpointId]) {
      await env.asOwner.mutation(api.checkpoints.revertFile, { checkpointId });
    }
    expect(await readFile(env, first.projectId, "a.txt")).toBe(BEFORE);

    await writeFile(env, first.projectId, "a.txt", FINAL);
    const reopen = () =>
      env.asOwner.mutation(api.checkpoints.reopenReview, {
        checkpointId: first.checkpointId,
      });
    expect(await reopen()).toBe(true);
    expect((await getDoc(env, second))?.status).toBe("pending");
    expect((await getDoc(env, first.checkpointId))?.status).toBe("pending");
    expect(await reopen()).toBe(false);
  });

  it("reopens them one by one when each ⌘Z brought one back", async () => {
    const env = setup();
    const middle = "a\nB\nc\nd\n";
    const first = await finishedRun(env, BEFORE, middle);
    const second = await seedCheckpoint(env, first.reply, "a.txt", {
      before: middle,
      finalContent: FINAL,
    });
    await writeFile(env, first.projectId, "a.txt", FINAL);
    for (const checkpointId of [second, first.checkpointId]) {
      await env.asOwner.mutation(api.checkpoints.revertFile, { checkpointId });
    }
    const statuses = async () => [
      (await getDoc(env, first.checkpointId))?.status,
      (await getDoc(env, second))?.status,
    ];
    const reopen = () =>
      env.asOwner.mutation(api.checkpoints.reopenReview, {
        checkpointId: first.checkpointId,
      });

    await writeFile(env, first.projectId, "a.txt", middle);
    expect(await reopen()).toBe(true);
    expect(await statuses()).toEqual(["pending", "reverted"]);

    await writeFile(env, first.projectId, "a.txt", FINAL);
    expect(await reopen()).toBe(true);
    expect(await statuses()).toEqual(["pending", "pending"]);
  });

  it("stays closed while a later run's changes were kept", async () => {
    const env = setup();
    const first = await finishedRun(env, BEFORE, "a\nB\nc\nd\n", {
      status: "reverted",
    });
    await seedCheckpoint(env, first.reply, "a.txt", {
      before: "a\nB\nc\nd\n",
      finalContent: FINAL,
      status: "accepted",
      keptIds: [0],
    });
    await writeFile(env, first.projectId, "a.txt", FINAL);
    expect(
      await env.asOwner.mutation(api.checkpoints.reopenReview, {
        checkpointId: first.checkpointId,
      }),
    ).toBe(false);
  });

  it("leaves a review closed before kept hunks were recorded", async () => {
    const env = setup();
    const run = await finishedRun(env, BEFORE, FINAL, { status: "accepted" });
    expect(
      await env.asOwner.mutation(api.checkpoints.reopenReview, {
        checkpointId: run.checkpointId,
      }),
    ).toBe(false);
  });
});
