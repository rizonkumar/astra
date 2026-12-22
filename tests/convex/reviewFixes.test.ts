import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api } from "../../convex/_generated/api";
import {
  getDoc,
  seedCheckpoint,
  seedCommand,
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
});

describe("branches.listOpen", () => {
  it("keeps open branches when many newer ones are merged", async () => {
    const env = setup();
    const projectId = await seedProject(env);
    const insert = (name: string, status: "open" | "merged") =>
      env.t.run((ctx) =>
        ctx.db.insert("branches", {
          projectId,
          ownerId: OWNER,
          name,
          status,
          baseAt: Date.now(),
          changes: 0,
          updatedAt: Date.now(),
        }),
      );
    await insert("flint/old-open", "open");
    for (let i = 0; i < 60; i++) await insert(`flint/merged-${i}`, "merged");

    const open = await env.asOwner.query(api.branches.listOpen, { projectId });
    expect(open.map((branch) => branch.name)).toEqual(["flint/old-open"]);
  });
});

describe("system.resetMessageForRetry", () => {
  it("clears the previous attempt's notice and context meter", async () => {
    const env = setup();
    const projectId = await seedProject(env);
    const conversationId = await seedConversation(env, projectId);
    const messageId = await seedMessage(env, conversationId, projectId, {
      status: "failed",
      notice: "small_model",
      contextTokens: 900,
      contextLimit: 1000,
    });
    await env.t.mutation(api.system.resetMessageForRetry, {
      internalKey: KEY,
      userId: OWNER,
      messageId,
    });
    const message = await getDoc(env, messageId);
    expect(message).toMatchObject({ status: "processing" });
    expect(message?.notice).toBeUndefined();
    expect(message?.contextTokens).toBeUndefined();
    expect(message?.contextLimit).toBeUndefined();
  });
});

describe("trash.deleteThreadForever", () => {
  it("deletes the thread's commands with its messages", async () => {
    const env = setup();
    const projectId = await seedProject(env);
    const conversationId = await seedConversation(env, projectId);
    const messageId = await seedMessage(env, conversationId, projectId);
    const message = (await getDoc(env, messageId))!;
    const commandId = await seedCommand(env, message);

    await env.asOwner.mutation(api.conversations.remove, {
      id: conversationId,
    });
    await env.asOwner.mutation(api.trash.deleteThreadForever, {
      id: conversationId,
    });
    expect(await env.t.run((ctx) => ctx.db.get(commandId))).toBeNull();
  });
});

describe("threadBoard.runStat", () => {
  it("counts what the run left, not later edits", async () => {
    const env = setup();
    const projectId = await seedProject(env, { "a.txt": "one\nrewritten\n" });
    const conversationId = await seedConversation(env, projectId);
    const messageId = await seedMessage(env, conversationId, projectId);
    const message = (await getDoc(env, messageId))!;
    // The run turned "one\n" into "one\ntwo\n"; the user then rewrote line 2.
    await seedCheckpoint(env, message, "a.txt", {
      before: "one\n",
      finalContent: "one\ntwo\n",
    });
    const stat = await env.asOwner.query(api.threadBoard.runStat, {
      conversationId,
    });
    expect(stat).toMatchObject({ added: 1, removed: 0 });
  });
});

describe("binary uploads", () => {
  const store = (env: ReturnType<typeof setup>) =>
    env.t.run((ctx) => ctx.storage.store(new Blob([new Uint8Array([1, 2])])));

  const importProject = (env: ReturnType<typeof setup>) =>
    env.asOwner.mutation(api.localImport.createProject, { name: "p" });

  it("refuses a blob another user already attached", async () => {
    const env = setup();
    const storageId = await store(env);
    const mine = await importProject(env);
    await env.asOwner.mutation(api.localImport.writeBatch, {
      projectId: mine,
      entries: [{ path: "logo.png", storageId }],
    });

    const theirs = await env.asStranger.mutation(
      api.localImport.createProject,
      { name: "q" },
    );
    await expect(
      env.asStranger.mutation(api.localImport.writeBatch, {
        projectId: theirs,
        entries: [{ path: "stolen.png", storageId }],
      }),
    ).rejects.toThrow("didn't upload correctly");
    await expect(
      env.asStranger.mutation(api.files.createBinaryFile, {
        projectId: theirs,
        name: "stolen.png",
        storageId,
      }),
    ).rejects.toThrow("didn't upload correctly");
  });

  it("refuses a blob that is no longer fresh", async () => {
    const env = setup();
    const storageId = await store(env);
    const projectId = await importProject(env);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 2 * 60 * 60 * 1000);
    try {
      await expect(
        env.asOwner.mutation(api.localImport.writeBatch, {
          projectId,
          entries: [{ path: "old.png", storageId }],
        }),
      ).rejects.toThrow("didn't upload correctly");
    } finally {
      vi.useRealTimers();
    }
  });

  it("lets the same owner send a blob again (a retried batch)", async () => {
    const env = setup();
    const storageId = await store(env);
    const projectId = await importProject(env);
    const entries = [{ path: "logo.png", storageId }];
    await env.asOwner.mutation(api.localImport.writeBatch, {
      projectId,
      entries,
    });
    await env.asOwner.mutation(api.localImport.writeBatch, {
      projectId,
      entries,
    });
    expect(
      await env.t.run((ctx) => ctx.storage.getUrl(storageId)),
    ).not.toBeNull();
  });
});

describe("git.getBaselinePage", () => {
  it("pages the synced baseline and checks the key", async () => {
    const env = setup();
    const projectId = await seedProject(env);
    await env.t.run(async (ctx) => {
      for (const path of ["a.ts", "b.ts"]) {
        await ctx.db.insert("gitBaseline", {
          projectId,
          path,
          blobSha: `sha-${path}`,
          fileUpdatedAt: 0,
        });
      }
    });
    const page = await env.t.query(api.git.getBaselinePage, {
      internalKey: KEY,
      projectId,
      cursor: null,
    });
    expect(page.isDone).toBe(true);
    expect(page.rows.map((row) => row.path).sort()).toEqual(["a.ts", "b.ts"]);
    await expect(
      env.t.query(api.git.getBaselinePage, {
        internalKey: "wrong",
        projectId,
        cursor: null,
      }),
    ).rejects.toThrow("Invalid internal key");
  });
});
