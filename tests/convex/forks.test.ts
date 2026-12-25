import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import {
  getDoc,
  seedConversation,
  seedMessage,
  seedProject,
  writeFile,
} from "./seed";
import { OWNER, setup } from "./setup";

type Env = ReturnType<typeof setup>;

const messagesOf = (env: Env, threadId: Id<"conversations">) =>
  env.t.run((ctx) =>
    ctx.db
      .query("messages")
      .withIndex("by_conversation", (q) => q.eq("conversationId", threadId))
      .collect(),
  );

const fork = (env: Env, messageId: Id<"messages">) =>
  env.asOwner.action(api.forks.fork, { messageId });

const twoTurns = async (
  env: Env,
  fields: Parameters<typeof seedConversation>[2] = {},
) => {
  const projectId = await seedProject(env, { "a.ts": "main" });
  const threadId = await seedConversation(env, projectId, fields);
  const send = (extra: Parameters<typeof seedMessage>[3]) =>
    seedMessage(env, threadId, projectId, extra);
  const ask1 = await send({ role: "user", content: "one", status: undefined });
  const reply1 = await send({
    content: "first",
    userId: OWNER,
    usage: { inputTokens: 5, outputTokens: 5 },
  });
  const ask2 = await send({ role: "user", content: "two", mode: "plan" });
  const reply2 = await send({ content: "second" });
  return { projectId, threadId, ask1, reply1, ask2, reply2 };
};

describe("forks.fork", () => {
  it("copies a thread up to and including a reply", async () => {
    const env = setup();
    const source = await twoTurns(env);
    const { thread, draft } = await fork(env, source.reply1);

    expect(draft).toBeNull();
    const copies = await messagesOf(env, thread._id);
    expect(copies.map((m) => m.content)).toEqual(["one", "first"]);
    // The run was paid for once, and the copy shows when it was sent.
    expect(copies[1].usage).toBeUndefined();
    expect(copies[0].sentAt).toBe(
      (await getDoc(env, source.ask1))!._creationTime,
    );
    expect(await getDoc(env, thread._id)).toMatchObject({
      title: "Thread (fork)",
      ownerId: OWNER,
      status: "completed",
      latestPrompt: "one",
    });
    expect((await getDoc(env, thread._id))?.deletedAt).toBeUndefined();
    expect(await messagesOf(env, source.threadId)).toHaveLength(4);
  });

  it("gives a message of the user's back to write again", async () => {
    const env = setup();
    const source = await twoTurns(env);
    const { thread, draft } = await fork(env, source.ask2);
    expect(draft).toEqual({ text: "two", mode: "plan" });
    const copies = await messagesOf(env, thread._id);
    expect(copies.map((m) => m.content)).toEqual(["one", "first"]);
  });

  it("copies a long thread in order, with its summary", async () => {
    const env = setup();
    const projectId = await seedProject(env);
    const threadId = await seedConversation(env, projectId);
    const ids: Id<"messages">[] = [];
    for (let index = 0; index < 120; index++) {
      ids.push(
        await seedMessage(env, threadId, projectId, {
          role: index % 2 ? "assistant" : "user",
          content: `${index}`,
        }),
      );
    }
    const through = (await getDoc(env, ids[59]))!;
    await env.t.run((ctx) =>
      ctx.db.patch(threadId, {
        memory: {
          summary: "Earlier",
          throughMessageId: through._id,
          throughTime: through._creationTime,
        },
      }),
    );
    const { thread } = await fork(env, ids[119]);
    const copies = await messagesOf(env, thread._id);
    expect(copies.map((m) => m.content)).toEqual(ids.map((_, i) => `${i}`));
    expect((await getDoc(env, thread._id))?.memory).toEqual({
      summary: "Earlier",
      throughMessageId: copies[59]._id,
      throughTime: copies[59]._creationTime,
    });
  });

  it("gives a branch thread's fork the branch as it was then", async () => {
    const env = setup();
    const source = await twoTurns(env, { onBranch: true });
    await writeFile(env, source.projectId, "a.ts", "main");
    const branchId = await env.t.run(async (ctx) => {
      const base = { projectId: source.projectId, updatedAt: 0 };
      const id = await ctx.db.insert("branches", {
        ...base,
        ownerId: OWNER,
        conversationId: source.threadId,
        name: "flint/thread",
        status: "open",
        baseAt: 0,
        changes: 2,
      });
      await ctx.db.patch(source.threadId, { branchId: id });
      const file = { ...base, branchId: id, kind: "file" as const };
      await ctx.db.insert("branchFiles", {
        ...file,
        path: "a.ts",
        content: "after two",
        baseExisted: true,
        baseContent: "main",
      });
      await ctx.db.insert("branchFiles", {
        ...file,
        path: "b.ts",
        content: "new",
        baseExisted: false,
      });
      const undo = {
        branchId: id,
        projectId: source.projectId,
        messageId: source.reply2,
      };
      await ctx.db.insert("branchUndo", {
        ...undo,
        path: "a.ts",
        prev: {
          kind: "file",
          content: "after one",
          baseExisted: true,
          baseContent: "main",
        },
      });
      await ctx.db.insert("branchUndo", { ...undo, path: "b.ts", prev: null });
      return id;
    });

    const { thread } = await fork(env, source.reply1);
    const forkedId = (await getDoc(env, thread._id))!.branchId!;
    expect(forkedId).not.toBe(branchId);
    const rowsOf = (id: Id<"branches">) =>
      env.t.run((ctx) =>
        ctx.db
          .query("branchFiles")
          .withIndex("by_branch_path", (q) => q.eq("branchId", id))
          .collect(),
      );
    expect((await rowsOf(forkedId)).map((r) => [r.path, r.content])).toEqual([
      ["a.ts", "after one"],
    ]);
    expect(await rowsOf(branchId)).toHaveLength(2);
    expect(await env.t.run((ctx) => ctx.db.get(forkedId))).toMatchObject({
      name: "flint/thread-2",
      changes: 1,
      conversationId: thread._id,
    });
  });

  it("keeps an image until the last copy of its message is gone", async () => {
    const env = setup();
    const source = await twoTurns(env);
    const storageId = await env.t.run(async (ctx) => {
      const id = await ctx.storage.store(new Blob(["image"]));
      await ctx.db.insert("uploads", {
        ownerId: OWNER,
        projectId: source.projectId,
        storageId: id,
        createdAt: 0,
        consumed: true,
      });
      await ctx.db.patch(source.ask1, {
        attachments: [
          { storageId: id, mimeType: "image/png", name: "a.png", size: 5 },
        ],
      });
      return id;
    });
    const { thread } = await fork(env, source.reply1);
    const url = () => env.t.run((ctx) => ctx.storage.getUrl(storageId));

    await env.asOwner.mutation(api.conversations.rewindTo, {
      messageId: source.ask1,
    });
    expect(await url()).not.toBeNull();
    const [copy] = await messagesOf(env, thread._id);
    await env.asOwner.mutation(api.conversations.rewindTo, {
      messageId: copy._id,
    });
    expect(await url()).toBeNull();
  });

  it("refuses strangers and a reply that is still running", async () => {
    const env = setup();
    const source = await twoTurns(env);
    await expect(
      env.asStranger.action(api.forks.fork, { messageId: source.reply1 }),
    ).rejects.toThrow();
    await env.t.run((ctx) =>
      ctx.db.patch(source.reply2, { status: "processing" }),
    );
    await expect(fork(env, source.reply2)).rejects.toThrow(/Wait until/);
  });
});

describe("sending an edited prompt", () => {
  const internalKey = `test-${crypto.randomUUID()}`;
  beforeEach(() => vi.stubEnv("FLINT_CONVEX_INTERNAL_KEY", internalKey));
  afterEach(() => vi.unstubAllEnvs());

  const withFile = async (env: Env) => {
    const source = await twoTurns(env);
    const storageId = await env.t.run(async (ctx) => {
      const id = await ctx.storage.store(new Blob(["image"]));
      await ctx.db.insert("uploads", {
        ownerId: OWNER,
        projectId: source.projectId,
        storageId: id,
        createdAt: 0,
        consumed: true,
      });
      await ctx.db.patch(source.ask2, {
        attachments: [
          { storageId: id, mimeType: "image/png", name: "a.png", size: 5 },
        ],
      });
      return id;
    });
    return { ...source, storageId };
  };
  const send = (
    env: Env,
    conversationId: Id<"conversations">,
    reuse: { messageId: Id<"messages">; storageIds: Id<"_storage">[] },
    userId = OWNER,
  ) =>
    env.t.mutation(api.system.startExchange, {
      internalKey,
      conversationId,
      userId,
      content: "two, better",
      mode: "agent",
      reuse,
    });

  it("goes on in the fork with its files, and leaves the original", async () => {
    const env = setup();
    const source = await withFile(env);
    const before = await messagesOf(env, source.threadId);
    const { thread } = await fork(env, source.ask2);
    await send(env, thread._id, {
      messageId: source.ask2,
      storageIds: [source.storageId],
    });

    const copies = await messagesOf(env, thread._id);
    expect(copies.map((m) => m.content)).toEqual([
      "one",
      "first",
      "two, better",
      "",
    ]);
    expect(copies[2].attachments?.[0].storageId).toBe(source.storageId);
    expect(await messagesOf(env, source.threadId)).toEqual(before);

    // The file stays until neither message shows it.
    const url = () => env.t.run((ctx) => ctx.storage.getUrl(source.storageId));
    await env.asOwner.mutation(api.conversations.rewindTo, {
      messageId: source.ask2,
    });
    expect(await url()).not.toBeNull();
  });

  it("still builds the plan that the original built", async () => {
    const env = setup();
    const source = await twoTurns(env);
    await env.t.run(async (ctx) => {
      await ctx.db.patch(source.reply1, {
        proposal: { title: "Plan", steps: [], files: [] },
      });
      await ctx.db.patch(source.ask2, { buildsPlan: source.reply1 });
    });
    const { thread } = await fork(env, source.ask2);
    await send(env, thread._id, { messageId: source.ask2, storageIds: [] });
    const copies = await messagesOf(env, thread._id);
    expect(copies[2].buildsPlan).toBe(copies[1]._id);
  });

  it("takes only the sender's own prompt and its own files", async () => {
    const env = setup();
    const source = await withFile(env);
    const { thread } = await fork(env, source.ask2);
    const files = [source.storageId];
    await expect(
      send(env, thread._id, { messageId: source.ask1, storageIds: files }),
    ).rejects.toThrow(/isn't in this message/);
    await expect(
      send(env, thread._id, { messageId: source.reply1, storageIds: [] }),
    ).rejects.toThrow(/no longer there/);
    await env.t.run((ctx) =>
      ctx.db.patch(source.ask2, { userId: "user_other" }),
    );
    await expect(
      send(env, thread._id, { messageId: source.ask2, storageIds: files }),
    ).rejects.toThrow(/no longer there/);
    // From another project of the same person.
    const elsewhere = await twoTurns(env);
    await expect(
      send(env, thread._id, { messageId: elsewhere.ask1, storageIds: [] }),
    ).rejects.toThrow(/no longer there/);
  });

  it("takes back a fork that never ran, and nothing else", async () => {
    const env = setup();
    const source = await twoTurns(env);
    const discard = (threadId: Id<"conversations">, by = env.asOwner) =>
      by.mutation(api.forks.discard, { threadId });

    const { thread } = await fork(env, source.reply1);
    expect(await discard(thread._id, env.asStranger)).toBe(false);
    expect(await discard(source.threadId)).toBe(false);
    expect(await discard(thread._id)).toBe(true);
    const gone = await getDoc(env, thread._id);
    expect(gone?.deletedAt).toBeDefined();
    expect(gone?.ownerId).toBeUndefined();

    const { thread: used } = await fork(env, source.ask2);
    await send(env, used._id, { messageId: source.ask2, storageIds: [] });
    expect(await discard(used._id)).toBe(false);
    expect((await getDoc(env, used._id))?.deletedAt).toBeUndefined();
  });

  it("takes back a new thread whose first message wasn't sent", async () => {
    const env = setup();
    const { projectId } = await twoTurns(env);
    const threadId = await env.asOwner.mutation(api.conversations.create, {
      projectId,
      title: "New thread",
      comparison: { id: "comparison-1", modelRef: "openai:gpt-5" },
    });
    const discard = (by: typeof env.asOwner) =>
      by.mutation(api.forks.discard, { threadId });
    expect(await discard(env.asStranger)).toBe(false);
    expect(await discard(env.asOwner)).toBe(true);
    expect((await getDoc(env, threadId))?.deletedAt).toBeDefined();
  });
});
