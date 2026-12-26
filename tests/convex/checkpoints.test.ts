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

/**
 * A finished run that edited `src/a.ts`, created `src/new.ts` in the existing
 * `src` folder, created the folder `docs` with `docs/b.md`, deleted `old.txt`
 * and touched `same.ts` without changing it.
 */
const finishedRun = async (env: Env) => {
  const projectId = await seedProject(env, {
    "src/a.ts": "a1\na2\na3",
    "old.txt": "bye",
    "same.ts": "same",
  });
  const conversationId = await seedConversation(env, projectId);
  const replyId = await seedMessage(env, conversationId, projectId, {
    status: "completed",
  });
  const reply = (await getDoc(env, replyId))!;

  const edited = await seedCheckpoint(env, reply, "src/a.ts", {
    before: "a1\na2\na3",
  });
  await writeFile(env, projectId, "src/a.ts", "a1\nA2\na3\na4");
  const created = await seedCheckpoint(env, reply, "src/new.ts", {
    existedBefore: false,
  });
  await writeFile(env, projectId, "src/new.ts", "new");
  await seedCheckpoint(env, reply, "docs", {
    existedBefore: false,
    isFolder: true,
  });
  await seedCheckpoint(env, reply, "docs/b.md", { existedBefore: false });
  await writeFile(env, projectId, "docs/b.md", "# B");
  const deleted = await seedCheckpoint(env, reply, "old.txt", {
    before: "bye",
  });
  await env.t.run(async (ctx) => {
    const file = await ctx.db
      .query("files")
      .withIndex("by_project", (q) => q.eq("projectId", projectId))
      .filter((q) => q.eq(q.field("name"), "old.txt"))
      .unique();
    await ctx.db.delete(file!._id);
  });
  await seedCheckpoint(env, reply, "same.ts", { before: "same" });

  return { projectId, conversationId, replyId, edited, created, deleted };
};

const list = (env: Env, messageId: Parameters<typeof getDoc>[1]) =>
  env.asOwner.query(api.checkpoints.listByMessage, {
    messageId: messageId as never,
  });

describe("checkpoints.listByMessage", () => {
  it("lists changed files by path with their kind, hiding no-op changes", async () => {
    const env = setup();
    const run = await finishedRun(env);
    const result = await list(env, run.replyId);
    expect(result.running).toBe(false);
    expect(result.files.map((f) => [f.path, f.kind, f.status])).toEqual([
      ["docs/b.md", "added", "pending"],
      ["old.txt", "deleted", "pending"],
      ["src/a.ts", "modified", "pending"],
      ["src/new.ts", "added", "pending"],
    ]);
  });

  it("gives a file another version when its diff changes, and only then", async () => {
    const env = setup();
    const run = await finishedRun(env);
    const versions = async () =>
      Object.fromEntries(
        (await list(env, run.replyId)).files.map((f) => [f.path, f.version]),
      );
    const before = await versions();
    expect(await versions()).toEqual(before);
    await writeFile(env, run.projectId, "src/a.ts", "a1\nA2\na3\na5");
    const after = await versions();
    expect(after["src/a.ts"]).not.toBe(before["src/a.ts"]);
    expect({ ...after, "src/a.ts": "" }).toEqual({ ...before, "src/a.ts": "" });
  });

  it("refuses other users", async () => {
    const env = setup();
    const run = await finishedRun(env);
    await expect(
      env.asStranger.query(api.checkpoints.listByMessage, {
        messageId: run.replyId,
      }),
    ).rejects.toThrow("Unauthorized");
  });
});

describe("checkpoints.runsByConversation / filesByConversation", () => {
  it("counts files and pending files per run, without folders", async () => {
    const env = setup();
    const run = await finishedRun(env);
    expect(
      await env.asOwner.query(api.checkpoints.runsByConversation, {
        conversationId: run.conversationId,
      }),
    ).toEqual([{ messageId: run.replyId, files: 5, pending: 5 }]);
  });

  it("gives +/- line counts per file", async () => {
    const env = setup();
    const run = await finishedRun(env);
    const byMessage = await env.asOwner.query(
      api.checkpoints.filesByConversation,
      { conversationId: run.conversationId },
    );
    const files = Object.fromEntries(
      byMessage[run.replyId].map((f) => [f.path, [f.added, f.removed]]),
    );
    expect(files).toEqual({
      "docs/b.md": [1, 0],
      "old.txt": [0, 1],
      "src/a.ts": [2, 1],
      "src/new.ts": [1, 0],
    });
  });
});

describe("checkpoints.revertRun", () => {
  it("puts every path back as it was before the run", async () => {
    const env = setup();
    const run = await finishedRun(env);
    await env.asOwner.mutation(api.checkpoints.revertRun, {
      messageId: run.replyId,
    });

    expect(await readFile(env, run.projectId, "src/a.ts")).toBe("a1\na2\na3");
    expect(await readFile(env, run.projectId, "old.txt")).toBe("bye");
    expect(await readFile(env, run.projectId, "src/new.ts")).toBeNull();
    expect(await readFile(env, run.projectId, "docs/b.md")).toBeNull();
    const docs = await env.t.run((ctx) =>
      ctx.db
        .query("files")
        .withIndex("by_project", (q) => q.eq("projectId", run.projectId))
        .filter((q) => q.eq(q.field("name"), "docs"))
        .first(),
    );
    expect(docs).toBeNull();
    // src existed before, so it stays.
    expect(await readFile(env, run.projectId, "same.ts")).toBe("same");

    const statuses = await env.t.run(async (ctx) =>
      (await ctx.db.query("checkpoints").collect()).map((c) => c.status),
    );
    expect(new Set(statuses)).toEqual(new Set(["reverted"]));
  });

  it("puts text back where an image was put since, and the image on undo", async () => {
    const env = setup();
    const projectId = await seedProject(env, { "logo.svg": "<svg/>" });
    const conversationId = await seedConversation(env, projectId);
    const replyId = await seedMessage(env, conversationId, projectId);
    const reply = (await getDoc(env, replyId))!;
    await seedCheckpoint(env, reply, "logo.svg", {
      before: "<svg/>",
      finalContent: null,
    });
    const logo = () =>
      env.t.run(async (ctx) => {
        const rows = await ctx.db
          .query("files")
          .withIndex("by_project", (q) => q.eq("projectId", projectId))
          .collect();
        return rows.map(({ content, storageId }) => ({ content, storageId }));
      });
    // The run deleted the text file and someone uploaded an image there.
    const storageId = await env.t.run(async (ctx) => {
      const file = await ctx.db.query("files").first();
      const storageId = await ctx.storage.store(new Blob(["png"]));
      await ctx.db.patch(file!._id, { content: undefined, storageId });
      return storageId;
    });

    const { undoId } = await env.asOwner.mutation(api.checkpoints.revertRun, {
      messageId: replyId,
    });
    expect(await logo()).toEqual([{ content: "<svg/>", storageId: undefined }]);

    await env.asOwner.mutation(api.checkpoints.undoRevert, {
      revertId: undoId!,
    });
    expect(await logo()).toEqual([{ content: undefined, storageId }]);
  });

  it("is refused while the run is still going", async () => {
    const env = setup();
    const run = await finishedRun(env);
    await env.t.run((ctx) =>
      ctx.db.patch(run.replyId, { status: "processing" }),
    );
    await expect(
      env.asOwner.mutation(api.checkpoints.revertRun, {
        messageId: run.replyId,
      }),
    ).rejects.toThrow("still working");
    expect(await readFile(env, run.projectId, "src/a.ts")).toBe(
      "a1\nA2\na3\na4",
    );
  });
});

describe("checkpoints.revertFile", () => {
  it("restores one file and leaves the rest of the run", async () => {
    const env = setup();
    const run = await finishedRun(env);
    await env.asOwner.mutation(api.checkpoints.revertFile, {
      checkpointId: run.edited,
    });
    expect(await readFile(env, run.projectId, "src/a.ts")).toBe("a1\na2\na3");
    expect(await readFile(env, run.projectId, "src/new.ts")).toBe("new");
    expect((await getDoc(env, run.edited))?.status).toBe("reverted");
    expect((await getDoc(env, run.created))?.status).toBe("pending");
  });

  it("recreates a file the run deleted", async () => {
    const env = setup();
    const run = await finishedRun(env);
    await env.asOwner.mutation(api.checkpoints.revertFile, {
      checkpointId: run.deleted,
    });
    expect(await readFile(env, run.projectId, "old.txt")).toBe("bye");
  });

  it("removes a file the run created", async () => {
    const env = setup();
    const run = await finishedRun(env);
    await env.asOwner.mutation(api.checkpoints.revertFile, {
      checkpointId: run.created,
    });
    expect(await readFile(env, run.projectId, "src/new.ts")).toBeNull();
  });

  it("refuses other users", async () => {
    const env = setup();
    const run = await finishedRun(env);
    await expect(
      env.asStranger.mutation(api.checkpoints.revertFile, {
        checkpointId: run.edited,
      }),
    ).rejects.toThrow("Unauthorized");
  });
});

describe("checkpoints.acceptRun / acceptFile", () => {
  it("keeps the run's changes and closes its review", async () => {
    const env = setup();
    const run = await finishedRun(env);
    await env.asOwner.mutation(api.checkpoints.acceptFile, {
      checkpointId: run.edited,
    });
    expect((await getDoc(env, run.edited))?.status).toBe("accepted");
    expect((await getDoc(env, run.created))?.status).toBe("pending");

    await env.asOwner.mutation(api.checkpoints.acceptRun, {
      messageId: run.replyId,
    });
    const statuses = await env.t.run(async (ctx) =>
      (await ctx.db.query("checkpoints").collect()).map((c) => c.status),
    );
    expect(new Set(statuses)).toEqual(new Set(["accepted"]));
    expect(await readFile(env, run.projectId, "src/a.ts")).toBe(
      "a1\nA2\na3\na4",
    );
    expect(
      await env.asOwner.query(api.checkpoints.runsByConversation, {
        conversationId: run.conversationId,
      }),
    ).toEqual([{ messageId: run.replyId, files: 5, pending: 0 }]);
  });

  it("does nothing when reverting an accepted run", async () => {
    const env = setup();
    const run = await finishedRun(env);
    await env.asOwner.mutation(api.checkpoints.acceptRun, {
      messageId: run.replyId,
    });
    await env.asOwner.mutation(api.checkpoints.revertRun, {
      messageId: run.replyId,
    });
    expect(await readFile(env, run.projectId, "src/new.ts")).toBe("new");
  });
});

describe("checkpoints.findFile", () => {
  it("resolves a path to a file id, or null", async () => {
    const env = setup();
    const run = await finishedRun(env);
    expect(
      await env.asOwner.query(api.checkpoints.findFile, {
        projectId: run.projectId,
        path: "./src/a.ts",
      }),
    ).toBeTruthy();
    expect(
      await env.asOwner.query(api.checkpoints.findFile, {
        projectId: run.projectId,
        path: "src",
      }),
    ).toBeNull();
  });
});
