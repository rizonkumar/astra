import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { takeBatch } from "../../convex/lib/batches";
import { gitBlobSha } from "../../convex/lib/git";
import {
  getDoc,
  readFile,
  seedCheckpoint,
  seedConversation,
  seedMessage,
  seedProject,
} from "./seed";
import { OWNER, setup } from "./setup";

const KEY = "test-internal-key";

beforeEach(() => {
  vi.stubEnv("FLINT_CONVEX_INTERNAL_KEY", KEY);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

type Env = ReturnType<typeof setup>;

/** Runs everything scheduled, including what that schedules. */
const runScheduled = (env: Env) =>
  env.t.finishAllScheduledFunctions(vi.runAllTimers);

/** A main-line or branch thread with a running reply. */
const startRun = async (
  env: Env,
  files: Record<string, string>,
  onBranch = false,
) => {
  const projectId = await seedProject(env, files);
  const conversationId = await seedConversation(env, projectId, { onBranch });
  const started = await env.t.mutation(api.system.startExchange, {
    internalKey: KEY,
    conversationId,
    content: "Change things",
    mode: "agent",
  });
  const run = { messageId: started.assistantMessageId, runId: started.runId };
  const branchId = started.branchId as Id<"branches"> | undefined;
  return { projectId, conversationId, run, branchId };
};

const finish = (
  env: Env,
  run: { messageId: Id<"messages">; runId: string },
  status: "completed" | "failed" = "completed",
) =>
  env.t.mutation(api.system.finishMessage, {
    internalKey: KEY,
    ...run,
    status,
  });

describe("a retried reply", () => {
  const write = (
    env: Env,
    projectId: Id<"projects">,
    run: { messageId: Id<"messages">; runId: string },
    find: string,
    replace: string,
  ) =>
    env.t.mutation(api.system.updateFile, {
      internalKey: KEY,
      projectId,
      run,
      path: "a.ts",
      edits: [{ find, replace }],
    });

  const attemptTwice = async (review: "revertFile" | "acceptFile") => {
    const env = setup();
    const { projectId, run } = await startRun(env, { "a.ts": "original" });
    await write(env, projectId, run, "original", "first");
    await finish(env, run, "failed");
    const { messageId } = run;
    const checkpoint = await env.t.run((ctx) =>
      ctx.db
        .query("checkpoints")
        .withIndex("by_message", (q) => q.eq("messageId", messageId))
        .first(),
    );
    await env.asOwner.mutation(api.checkpoints[review], {
      checkpointId: checkpoint!._id,
    });
    const { runId } = (await env.t.mutation(api.system.resetMessageForRetry, {
      internalKey: KEY,
      userId: OWNER,
      messageId,
    }))!;
    const retry = { messageId, runId };
    const now = review === "revertFile" ? "original" : "first";
    await write(env, projectId, retry, now, "second");
    await finish(env, retry);
    return { env, projectId, messageId };
  };

  it.each(["revertFile", "acceptFile"] as const)(
    "can be undone after its first attempt was settled by %s",
    async (review) => {
      const { env, projectId, messageId } = await attemptTwice(review);
      await env.asOwner.mutation(api.checkpoints.revertRun, { messageId });
      expect(await readFile(env, projectId, "a.ts")).toBe("original");
    },
  );
});

it("undoes every file of a run with hundreds of them", async () => {
  const env = setup();
  const projectId = await seedProject(env);
  const conversationId = await seedConversation(env, projectId);
  const messageId = await seedMessage(env, conversationId, projectId);
  const message = (await getDoc(env, messageId))!;
  for (let i = 0; i < 230; i++) {
    await seedCheckpoint(env, message, `gone-${i}.ts`, {
      existedBefore: false,
    });
  }
  await env.asOwner.mutation(api.checkpoints.revertRun, { messageId });
  const left = await env.t.run((ctx) =>
    ctx.db
      .query("checkpoints")
      .withIndex("by_message_status", (q) =>
        q.eq("messageId", messageId).eq("status", "pending"),
      )
      .collect(),
  );
  expect(left).toEqual([]);
});

it("merges a branch that renamed a folder", async () => {
  const env = setup();
  const { projectId, run, branchId } = await startRun(
    env,
    { "old/a.ts": "a", "old/b.ts": "b" },
    true,
  );
  await env.t.mutation(api.system.renameFile, {
    internalKey: KEY,
    projectId,
    branchId,
    run,
    path: "old",
    newName: "new",
  });
  await finish(env, run);
  await env.asOwner.mutation(api.branches.merge, { branchId: branchId! });
  expect(await readFile(env, projectId, "new/a.ts")).toBe("a");
  expect(await readFile(env, projectId, "old/a.ts")).toBeNull();
});

describe("deleting", () => {
  it("a long thread takes all of it, in steps", async () => {
    vi.useFakeTimers();
    const env = setup();
    const projectId = await seedProject(env);
    const id = await seedConversation(env, projectId);
    for (let i = 0; i < 60; i++) await seedMessage(env, id, projectId);
    await env.asOwner.mutation(api.conversations.remove, { id });
    await env.asOwner.mutation(api.trash.deleteThreadForever, { id });
    const { threads } = await env.asOwner.query(api.trash.list, {});
    expect(threads).toEqual([]);

    await runScheduled(env);
    expect(await getDoc(env, id)).toBeNull();
    const messages = await env.t.run((ctx) =>
      ctx.db.query("messages").collect(),
    );
    expect(messages).toEqual([]);
  });

  it("a folder also removes the saved versions of its files", async () => {
    vi.useFakeTimers();
    const env = setup();
    const projectId = await seedProject(env, { "src/a.ts": "1" });
    const folderId = await env.t.run(async (ctx) => {
      const files = await ctx.db.query("files").collect();
      const file = files.find(({ name }) => name === "a.ts")!;
      for (let i = 0; i < 3; i++) {
        await ctx.db.insert("fileVersions", {
          projectId,
          fileId: file._id,
          content: `${i}`,
          source: "user",
          createdAt: i,
        });
      }
      return file.parentId!;
    });
    await env.asOwner.mutation(api.files.deleteFile, { id: folderId });
    await env.asOwner.mutation(api.trash.empty, {});
    await runScheduled(env);
    const versions = await env.t.run((ctx) =>
      ctx.db.query("fileVersions").collect(),
    );
    expect(versions).toEqual([]);
  });
});

it("copies a folder with more files than one step takes", async () => {
  vi.useFakeTimers();
  const env = setup();
  const files = Object.fromEntries(
    Array.from({ length: 250 }, (_, i) => [`src/f${i}.ts`, `${i}`]),
  );
  const projectId = await env.asOwner.mutation(api.localImport.createProject, {
    name: "Big",
  });
  const entries = Object.entries(files).map(([path, content]) => ({
    path,
    content,
  }));
  for (let i = 0; i < entries.length; i += 50) {
    await env.asOwner.mutation(api.localImport.writeBatch, {
      projectId,
      entries: entries.slice(i, i + 50),
    });
  }
  const copy = await env.asOwner.mutation(api.dashboard.duplicate, {
    id: projectId,
  });
  await runScheduled(env);
  const copied = await env.t.run((ctx) =>
    ctx.db
      .query("files")
      .withIndex("by_project", (q) => q.eq("projectId", copy))
      .collect(),
  );
  const names = copied.filter((f) => f.type === "file").map((f) => f.name);
  expect(new Set(names).size).toBe(250);
  expect(names).toHaveLength(250);
});

it("pulls a file that takes the place of a folder", async () => {
  const env = setup();
  const projectId = await seedProject(env);
  await env.t.mutation(api.git.connect, {
    internalKey: KEY,
    projectId,
    owner: "acme",
    repo: "app",
    branch: "main",
  });
  const apply = (
    entries: (
      | { path: string; sha: string; content: string }
      | { path: string; deleted: true }
    )[],
  ) =>
    env.t.mutation(api.git.applyRemote, {
      internalKey: KEY,
      projectId,
      entries,
      force: false,
    });
  await apply([
    { path: "config/a.ts", sha: await gitBlobSha("a"), content: "a" },
  ]);
  await apply([
    { path: "config/a.ts", deleted: true },
    {
      path: "config",
      sha: await gitBlobSha("now a file"),
      content: "now a file",
    },
  ]);
  expect(await readFile(env, projectId, "config")).toBe("now a file");
});

it("saves a tool server whose chosen project was deleted", async () => {
  const env = setup();
  const [kept, gone] = [await seedProject(env), await seedProject(env)];
  const serverId = await env.t.mutation(api.mcp.createForServer, {
    internalKey: KEY,
    ownerId: OWNER,
    name: "Docs",
    url: "https://mcp.example.com/mcp",
    transport: "http",
    headerHints: [],
    scope: "projects",
    projectIds: [kept, gone],
  });
  await env.t.run((ctx) => ctx.db.delete(gone));
  await env.asOwner.mutation(api.mcp.setScope, {
    serverId,
    scope: "projects",
    projectIds: [kept, gone],
  });
  const server = await env.t.run((ctx) => ctx.db.get(serverId));
  expect(server?.projectIds).toEqual([kept]);
});

it("shows a settled thread again when a retry of its reply fails", async () => {
  const env = setup();
  const projectId = await seedProject(env);
  const settledAt = Date.now() + 1_000;
  const conversationId = await seedConversation(env, projectId, {
    settledAt,
    status: "failed",
  });
  await seedMessage(env, conversationId, projectId, {
    status: "failed",
    startedAt: settledAt + 1_000,
  });
  const [row] = await env.asOwner.query(api.threadBoard.board, {});
  expect(row.state).toBe("failed");
});

it("closes questions nobody answered, for the run that asked only", async () => {
  const env = setup();
  const { conversationId, run } = await startRun(env, {});
  await env.t.mutation(api.system.setQuestions, {
    internalKey: KEY,
    ...run,
    items: [{ question: "Which one?", options: ["A", "B"] }],
  });
  const close = (runId: string) =>
    env.t.mutation(api.system.closeQuestions, {
      internalKey: KEY,
      messageId: run.messageId,
      runId,
    });
  await close("another");
  expect((await getDoc(env, conversationId))?.awaitingAnswer).toBe(true);
  await close(run.runId);
  expect((await getDoc(env, conversationId))?.awaitingAnswer).toBeUndefined();
  expect((await getDoc(env, run.messageId))?.questions?.answers).toEqual([
    null,
  ]);
});

describe("takeBatch", () => {
  const rows = async function* (count: number, size: number) {
    for (let i = 0; i < count; i++) yield "x".repeat(size);
  };

  it("stops at the row limit and at the byte limit", async () => {
    expect(await takeBatch(rows(3, 1), 2)).toMatchObject({ done: false });
    const big = await takeBatch(rows(10, 1_000), 100, 2_500);
    expect(big.batch).toHaveLength(3);
    expect(big.done).toBe(false);
    expect((await takeBatch(rows(3, 1), 10)).done).toBe(true);
  });
});
