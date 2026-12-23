import { randomBytes } from "node:crypto";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { api, internal } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { seedConversation, seedProject } from "./seed";
import { OWNER, setup, STRANGER } from "./setup";

const KEY = randomBytes(16).toString("hex");
const figma = { fileKey: "AbCdEfGhIjKl", nodeId: "1:2", name: "Sign in" };

beforeEach(() => {
  vi.stubEnv("FLINT_CONVEX_INTERNAL_KEY", KEY);
});

type Env = ReturnType<typeof setup>;

const store = (env: Env, type = "image/png") =>
  env.t.run((ctx) => ctx.storage.store(new Blob(["bytes"], { type })));

const register = (
  env: Env,
  projectId: Id<"projects">,
  storageId: Id<"_storage">,
  userId = OWNER,
) =>
  env.t.mutation(api.figma.registerFrame, {
    internalKey: KEY,
    projectId,
    userId,
    figma,
    storageIds: [storageId],
  });

const file = (storageId: Id<"_storage">, over: object = {}) => ({
  storageId,
  mimeType: "image/png",
  name: "figma-sign-in.png",
  size: 5,
  ...over,
});

const startRun = async (env: Env, onBranch: boolean) => {
  const projectId = await seedProject(env, { "a.txt": "a" });
  const conversationId = await seedConversation(env, projectId, { onBranch });
  const started = await env.t.mutation(api.system.startExchange, {
    internalKey: KEY,
    conversationId,
    content: "Build it",
    mode: "agent",
  });
  return {
    projectId,
    args: {
      internalKey: KEY,
      projectId,
      ...(started.branchId && { branchId: started.branchId }),
      run: { messageId: started.assistantMessageId, runId: started.runId },
    },
  };
};

describe("the Figma token", () => {
  const save = (env: Env, ownerId: string, encryptedToken: string) =>
    env.t.mutation(api.figma.upsertTokenForServer, {
      internalKey: KEY,
      ownerId,
      encryptedToken,
      hint: "abcd",
    });

  it("belongs to one person and never reaches the browser", async () => {
    const env = setup();
    await save(env, OWNER, "sealed");
    const shown = await env.asOwner.query(api.figma.token, {});
    expect(shown?.hint).toBe("abcd");
    expect(JSON.stringify(shown)).not.toContain("sealed");
    expect(await env.asStranger.query(api.figma.token, {})).toBeNull();

    const read = (ownerId: string, internalKey = KEY) =>
      env.t.query(api.figma.getTokenForServer, { internalKey, ownerId });
    expect(await read(OWNER)).toBe("sealed");
    expect(await read(STRANGER)).toBeNull();
    await expect(read(OWNER, "wrong")).rejects.toThrow();

    await env.asStranger.mutation(api.figma.removeToken, {});
    expect(await read(OWNER)).toBe("sealed");
    await env.asOwner.mutation(api.figma.removeToken, {});
    expect(await read(OWNER)).toBeNull();
  });
});

describe("an attached frame", () => {
  it("can only be registered by people who can edit", async () => {
    const env = setup();
    const projectId = await seedProject(env);
    const storageId = await store(env);
    await expect(register(env, projectId, storageId, STRANGER)).rejects.toThrow(
      "not change it",
    );
    await env.t.run((ctx) =>
      ctx.db.insert("projectMembers", {
        projectId,
        userId: STRANGER,
        role: "viewer",
        name: "V",
      }),
    );
    await expect(register(env, projectId, storageId, STRANGER)).rejects.toThrow(
      "not change it",
    );
  });

  it("is marked by the server, not by who sends it", async () => {
    const env = setup();
    const projectId = await seedProject(env);
    const conversationId = await seedConversation(env, projectId);
    const [real, fake] = [await store(env), await store(env)];
    await register(env, projectId, real);
    await env.asOwner.mutation(api.conversations.registerAttachment, {
      projectId,
      storageId: fake,
    });
    await env.t.mutation(api.system.startExchange, {
      internalKey: KEY,
      conversationId,
      userId: OWNER,
      content: "Build it",
      mode: "agent",
      attachments: [file(real), file(fake, { figma })],
    });
    const message = await env.t.run((ctx) =>
      ctx.db
        .query("messages")
        .filter((q) => q.eq(q.field("role"), "user"))
        .first(),
    );
    expect(message?.attachments?.map((a) => a.figma)).toEqual([
      figma,
      undefined,
    ]);
  });

  it("keeps its mark when the message is copied to be edited", async () => {
    const env = setup();
    const projectId = await seedProject(env);
    const storageId = await store(env);
    await register(env, projectId, storageId);
    const copy = await env.asOwner.action(api.conversations.copyAttachment, {
      projectId,
      storageId,
    });
    const upload = await env.t.run((ctx) =>
      ctx.db
        .query("uploads")
        .filter((q) => q.eq(q.field("storageId"), copy))
        .unique(),
    );
    expect(upload?.figma).toEqual(figma);
    await expect(
      env.asStranger.mutation(internal.conversations.registerCopy, {
        projectId,
        storageId: await store(env),
        from: storageId,
      }),
    ).rejects.toThrow();
  });
});

describe("a project from a frame", () => {
  it("starts with the frame on its first message", async () => {
    const env = setup();
    const files = [
      file(await store(env)),
      file(await store(env, "text/plain"), {
        mimeType: "text/plain",
        name: "figma-sign-in.txt",
      }),
    ];
    const { projectId } = await env.t.mutation(
      api.system.createProjectForServer,
      {
        internalKey: KEY,
        ownerId: OWNER,
        name: "sign-in",
        conversationTitle: "t",
        prompt: "Build it",
        design: { figma, files },
      },
    );
    const [messages, uploads] = await env.t.run(async (ctx) => [
      await ctx.db.query("messages").collect(),
      await ctx.db.query("uploads").collect(),
    ]);
    const first = messages.find((m) => m.role === "user");
    expect(first?.attachments).toHaveLength(2);
    expect(first?.attachments?.[0].figma).toEqual(figma);
    expect(uploads.map((u) => [u.projectId, u.consumed])).toEqual([
      [projectId, true],
      [projectId, true],
    ]);
  });
});

describe("an image the agent saves", () => {
  it("shows in the review and goes when the run is reverted", async () => {
    const env = setup();
    const { projectId, args } = await startRun(env, false);
    const path = "public/hero.png";
    await env.t.mutation(api.system.createImageFile, {
      ...args,
      path,
      storageId: await store(env),
    });
    await env.t.mutation(api.system.finishMessage, {
      internalKey: KEY,
      ...args.run,
      status: "completed",
    });
    const review = () =>
      env.asOwner.query(api.checkpoints.listByMessage, {
        messageId: args.run.messageId,
      });
    const [saved] = (await review()).files;
    expect(saved).toMatchObject({ path, kind: "added", status: "pending" });
    const checkpoint = await env.t.run((ctx) =>
      ctx.db
        .query("checkpoints")
        .filter((q) => q.eq(q.field("path"), path))
        .unique(),
    );
    const diff = await env.asOwner.query(api.checkpoints.getDiff, {
      checkpointId: checkpoint!._id,
    });
    expect(diff.binary).toBe(true);

    await env.asOwner.mutation(api.checkpoints.revertRun, {
      messageId: args.run.messageId,
    });
    const [read] = await env.t.query(api.system.readFiles, {
      internalKey: KEY,
      projectId,
      paths: [path],
    });
    expect(read.error).toBeDefined();
  });

  it("is refused on a branch, outside a run and over a file", async () => {
    const env = setup();
    const branch = await startRun(env, true);
    const save = async (args: object, path = "b.png") =>
      env.t.mutation(api.system.createImageFile, {
        ...(args as typeof branch.args),
        path,
        storageId: await store(env),
      });
    await expect(save(branch.args)).rejects.toThrow("on a branch");
    const main = await startRun(env, false);
    await expect(save({ ...main.args, run: undefined })).rejects.toThrow(
      "Only a running agent",
    );
    await expect(save(main.args, "a.txt")).rejects.toThrow("already exists");
  });
});
