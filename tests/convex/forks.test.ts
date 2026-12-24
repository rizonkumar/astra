import { describe, expect, it } from "vitest";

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
