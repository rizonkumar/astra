/** Regressions found in the review before launch. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api, internal } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { STALE_RUN_MS } from "../../convex/lib/runs";
import { getDoc, seedConversation, seedMessage, seedProject } from "./seed";
import { OWNER, setup, STRANGER } from "./setup";

const KEY = "test-internal-key";
const DAY = 24 * 60 * 60_000;
type Env = ReturnType<typeof setup>;

beforeEach(() => {
  vi.stubEnv("FLINT_CONVEX_INTERNAL_KEY", KEY);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

const start = async (
  env: Env,
  projectId: Id<"projects">,
  { onBranch = false } = {},
) => {
  const conversationId = await seedConversation(env, projectId, {
    ...(onBranch && { onBranch: true }),
  });
  const started = await env.t.mutation(api.system.startExchange, {
    internalKey: KEY,
    conversationId,
    content: "Go",
    mode: "agent",
  });
  const run = { messageId: started.assistantMessageId, runId: started.runId };
  const branchId = (started.branchId ?? undefined) as
    Id<"branches"> | undefined;
  return {
    conversationId,
    branchId,
    started,
    run,
    args: { internalKey: KEY, projectId, branchId, run },
  };
};

const finish = (env: Env, run: { messageId: Id<"messages">; runId: string }) =>
  env.t.mutation(api.system.finishMessage, {
    internalKey: KEY,
    ...run,
    status: "completed",
  });

const branchRows = (env: Env, branchId: Id<"branches">) =>
  env.t.run((ctx) =>
    ctx.db
      .query("branchFiles")
      .withIndex("by_branch_path", (q) => q.eq("branchId", branchId))
      .collect(),
  );

describe("a run that changed a file too large to keep twice", () => {
  const big = `start\n${"x".repeat(600_000)}`;

  it("finishes, and its change can be undone", async () => {
    const env = setup();
    const projectId = await seedProject(env, { "data.json": big });
    const { run, args } = await start(env, projectId);
    await env.t.mutation(api.system.updateFile, {
      ...args,
      path: "data.json",
      edits: [{ find: "start", replace: "begin" }],
    });
    expect(await finish(env, run)).toBe(true);
    expect((await getDoc(env, run.messageId))?.status).toBe("completed");
    const { files } = await env.asOwner.query(api.checkpoints.listByMessage, {
      messageId: run.messageId,
    });
    expect(files).toMatchObject([{ path: "data.json", kind: "modified" }]);
  });

  it("seals many files over several steps", async () => {
    vi.useFakeTimers();
    const env = setup();
    const names = ["a", "b", "c", "d"].map((name) => `${name}.txt`);
    const text = "x".repeat(400_000);
    const projectId = await seedProject(
      env,
      Object.fromEntries(names.map((name) => [name, `${name}${text}`])),
    );
    const { run, args } = await start(env, projectId);
    for (const name of names) {
      await env.t.mutation(api.system.updateFile, {
        ...args,
        path: name,
        content: "short",
      });
    }
    await finish(env, run);
    await env.t.finishAllScheduledFunctions(vi.runAllTimers);
    const sealed = await env.t.run((ctx) =>
      ctx.db.query("checkpoints").collect(),
    );
    expect(sealed.map((row) => row.finalContent)).toEqual(
      names.map(() => "short"),
    );
  });

  it("settles stale replies one by one", async () => {
    vi.useFakeTimers();
    const env = setup();
    const projectId = await seedProject(env);
    const replies: Id<"messages">[] = [];
    for (let i = 0; i < 2; i++) {
      const threadId = await seedConversation(env, projectId);
      replies.push(
        await seedMessage(env, threadId, projectId, { status: "processing" }),
      );
    }
    vi.setSystemTime(Date.now() + 2 * STALE_RUN_MS);
    const { interrupted } = await env.t.mutation(
      internal.runs.recoverStaleRuns,
      {},
    );
    expect(interrupted).toBe(2);
    await env.t.finishAllScheduledFunctions(vi.runAllTimers);
    for (const id of replies) {
      expect((await getDoc(env, id))?.status).toBe("failed");
    }
  });
});

describe("blobs stored without an upload row", () => {
  it("can't be claimed by someone else once a file shows them", async () => {
    const env = setup();
    const projectId = await seedProject(env);
    const storageId = await env.t.run((ctx) =>
      ctx.storage.store(new Blob(["png"])),
    );
    await env.t.run((ctx) =>
      ctx.db.insert("files", {
        projectId,
        name: "i.png",
        type: "file",
        storageId,
        updatedAt: 1,
      }),
    );
    const theirs = await env.t.run((ctx) =>
      ctx.db.insert("projects", {
        name: "Theirs",
        ownerId: STRANGER,
        updatedAt: 1,
      }),
    );
    const stranger = env.t.withIdentity({ subject: STRANGER });
    await expect(
      stranger.mutation(api.files.createBinaryFile, {
        projectId: theirs,
        name: "mine.png",
        storageId,
      }),
    ).rejects.toThrow("didn't upload correctly");
    await expect(
      stranger.mutation(api.conversations.registerAttachment, {
        projectId: theirs,
        storageId,
      }),
    ).rejects.toThrow("didn't upload correctly");
  });

  it("are removed when an attached image was never sent", async () => {
    vi.useFakeTimers();
    const env = setup();
    const projectId = await seedProject(env);
    const storageId = await env.t.run((ctx) =>
      ctx.storage.store(new Blob(["png"])),
    );
    await env.asOwner.mutation(api.conversations.registerAttachment, {
      projectId,
      storageId,
    });
    vi.setSystemTime(Date.now() + 2 * DAY);
    await env.t.mutation(internal.storage.removeUnused, {});
    await env.t.finishAllScheduledFunctions(vi.runAllTimers);
    const left = await env.t.run(async (ctx) => ({
      blob: await ctx.db.system.get(storageId),
      uploads: await ctx.db.query("uploads").collect(),
    }));
    expect(left).toEqual({ blob: null, uploads: [] });
    expect((await env.asOwner.query(api.storage.mine, {})).bytes).toBe(0);
  });
});

describe("branches", () => {
  it("keep nothing of a change that is too large for them", async () => {
    const env = setup();
    const projectId = await seedProject(env);
    await env.t.run(async (ctx) => {
      const parentId = await ctx.db.insert("files", {
        projectId,
        name: "many",
        type: "folder",
        updatedAt: 1,
      });
      for (let i = 0; i < 600; i++) {
        await ctx.db.insert("files", {
          projectId,
          parentId,
          name: `${i}.txt`,
          type: "file",
          content: "x",
          updatedAt: 1,
        });
      }
    });
    const { args, branchId } = await start(env, projectId, { onBranch: true });
    await expect(
      env.t.mutation(api.system.deleteFiles, { ...args, paths: ["many"] }),
    ).rejects.toThrow("at most 500 files");
    expect(await branchRows(env, branchId!)).toEqual([]);
    // 600 files take a while on a busy machine.
  }, 20_000);

  it("are put back by editing an earlier message in a fork", async () => {
    const env = setup();
    const projectId = await seedProject(env, { "a.ts": "main" });
    const { args, run } = await start(env, projectId, { onBranch: true });
    await env.t.mutation(api.system.updateFile, {
      ...args,
      path: "a.ts",
      content: "agent",
    });
    await finish(env, run);
    const { thread } = await env.asOwner.action(api.forks.fork, {
      messageId: run.messageId,
    });
    const forked = (await getDoc(env, thread._id))!.branchId!;
    expect(await branchRows(env, forked)).toHaveLength(1);
    const first = await env.t.run((ctx) =>
      ctx.db
        .query("messages")
        .withIndex("by_conversation", (q) => q.eq("conversationId", thread._id))
        .first(),
    );
    await env.asOwner.mutation(api.conversations.rewindTo, {
      messageId: first!._id,
    });
    expect(await branchRows(env, forked)).toEqual([]);
    // The original keeps its own.
    expect(await branchRows(env, args.branchId!)).toHaveLength(1);
  });
});

describe("replacing a project's files", () => {
  it("counts only what comes after the clear", async () => {
    vi.stubEnv("FLINT_MAX_STORAGE_MB", "1");
    const env = setup();
    const projectId = await seedProject(env);
    await env.t.run(async (ctx) => {
      for (const row of await ctx.db.query("projectSizes").collect()) {
        await ctx.db.delete(row._id);
      }
      await ctx.db.insert("projectSizes", {
        projectId,
        ownerId: OWNER,
        bytes: 800_000,
      });
    });
    const room = (bytes: number) =>
      env.t.query(api.github.assertRoomToReplace, {
        internalKey: KEY,
        projectId,
        bytes,
      });
    await expect(room(900_000)).resolves.toBeNull();
    await expect(room(2_000_000)).rejects.toThrow("Storage is full");
    await env.t.mutation(api.github.clearFiles, {
      internalKey: KEY,
      projectId,
    });
    expect((await env.asOwner.query(api.storage.mine, {})).bytes).toBe(0);
  });
});

describe("a link with an id that can't be one", () => {
  it("is a missing project, not an error", async () => {
    const env = setup();
    expect(await env.asOwner.query(api.projects.getById, { id: "abc" })).toBe(
      null,
    );
    expect(
      await env.t.query(api.github.getProject, {
        internalKey: KEY,
        projectId: "abc",
      }),
    ).toBeNull();
  });
});
