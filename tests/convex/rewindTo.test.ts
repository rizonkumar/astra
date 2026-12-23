import { describe, expect, it } from "vitest";

import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import {
  getDoc,
  readFile,
  seedCheckpoint,
  seedCommand,
  seedConversation,
  seedMessage,
  seedProject,
  writeFile,
} from "./seed";
import { setup } from "./setup";

type Env = ReturnType<typeof setup>;

/**
 * A thread of two turns. Turn 1's reply created `notes.md`; turn 2's reply
 * edited `a.ts` (was "v1", now "v2") and queued a command.
 */
const twoTurns = async (env: Env) => {
  const projectId = await seedProject(env, { "a.ts": "v1" });
  const conversationId = await seedConversation(env, projectId);
  const message = (fields: Parameters<typeof seedMessage>[3]) =>
    seedMessage(env, conversationId, projectId, fields);

  const ask1 = await message({ role: "user", content: "first", mode: "ask" });
  const reply1 = await message({ status: "completed", content: "one" });
  await writeFile(env, projectId, "notes.md", "new notes");
  const reply1Doc = (await getDoc(env, reply1))!;
  await seedCheckpoint(env, reply1Doc, "notes.md", { existedBefore: false });

  const ask2 = await message({
    role: "user",
    content: "second",
    mode: "plan",
  });
  const reply2 = await message({ status: "completed", content: "two" });
  const reply2Doc = (await getDoc(env, reply2))!;
  await seedCheckpoint(env, reply2Doc, "a.ts", { before: "v1" });
  await writeFile(env, projectId, "a.ts", "v2");
  const command = await seedCommand(env, reply2Doc, { status: "completed" });
  await env.t.run((ctx) =>
    ctx.db.patch(conversationId, { status: "completed" }),
  );
  return {
    projectId,
    conversationId,
    ask1,
    reply1,
    ask2,
    reply2,
    command,
  };
};

const messagesOf = (env: Env, conversationId: Id<"conversations">) =>
  env.t.run((ctx) =>
    ctx.db
      .query("messages")
      .withIndex("by_conversation", (q) =>
        q.eq("conversationId", conversationId),
      )
      .collect(),
  );

const rewind = (env: Env, messageId: Id<"messages">) =>
  env.asOwner.mutation(api.conversations.rewindTo, { messageId });

describe("conversations.rewindTo", () => {
  it("drops the message and everything after, undoing later edits", async () => {
    const env = setup();
    const thread = await twoTurns(env);

    expect(await rewind(env, thread.ask2)).toEqual({
      done: true,
      content: "second",
      mode: "plan",
    });

    const left = await messagesOf(env, thread.conversationId);
    expect(left.map((m) => m._id)).toEqual([thread.ask1, thread.reply1]);
    // Turn 2's edit is undone; turn 1's file stays.
    expect(await readFile(env, thread.projectId, "a.ts")).toBe("v1");
    expect(await readFile(env, thread.projectId, "notes.md")).toBe("new notes");
    // Its checkpoints and commands are gone.
    expect(await getDoc(env, thread.command)).toBeNull();
    const checkpoints = await env.t.run((ctx) =>
      ctx.db.query("checkpoints").collect(),
    );
    expect(checkpoints.map((c) => c.messageId)).toEqual([thread.reply1]);
    // The thread shows the remaining reply's status.
    expect((await getDoc(env, thread.conversationId))?.status).toBe(
      "completed",
    );
    // And lists tell it apart by the prompt that is left.
    expect((await getDoc(env, thread.conversationId))?.latestPrompt).toBe(
      "first",
    );
  });

  it("rewinding to the first message undoes every turn and clears the status", async () => {
    const env = setup();
    const thread = await twoTurns(env);

    expect(await rewind(env, thread.ask1)).toEqual({
      done: true,
      content: "first",
      mode: "ask",
    });
    expect(await messagesOf(env, thread.conversationId)).toEqual([]);
    expect(await readFile(env, thread.projectId, "a.ts")).toBe("v1");
    expect(await readFile(env, thread.projectId, "notes.md")).toBeNull();
    const conversation = await getDoc(env, thread.conversationId);
    expect(conversation?.status).toBeUndefined();
    expect(conversation?.latestPrompt).toBeUndefined();
  });

  it("leaves already-reverted checkpoints alone", async () => {
    const env = setup();
    const thread = await twoTurns(env);
    // The user reverted turn 2 and then typed their own change.
    await env.t.run(async (ctx) => {
      for (const c of await ctx.db.query("checkpoints").collect()) {
        if (c.messageId === thread.reply2) {
          await ctx.db.patch(c._id, { status: "reverted" });
        }
      }
    });
    await writeFile(env, thread.projectId, "a.ts", "user edit");
    await rewind(env, thread.ask2);
    expect(await readFile(env, thread.projectId, "a.ts")).toBe("user edit");
  });

  it("defaults the mode to agent", async () => {
    const env = setup();
    const projectId = await seedProject(env);
    const conversationId = await seedConversation(env, projectId);
    const ask = await seedMessage(env, conversationId, projectId, {
      role: "user",
      content: "hi",
    });
    expect(await rewind(env, ask)).toEqual({
      done: true,
      content: "hi",
      mode: "agent",
    });
  });

  it("refuses while the agent is still working", async () => {
    const env = setup();
    const thread = await twoTurns(env);
    await env.t.run((ctx) =>
      ctx.db.patch(thread.reply2, { status: "processing" }),
    );
    await expect(rewind(env, thread.ask2)).rejects.toThrow(
      "The agent is still working",
    );
    expect(await messagesOf(env, thread.conversationId)).toHaveLength(4);
  });

  it("only rewinds to a user message", async () => {
    const env = setup();
    const thread = await twoTurns(env);
    await expect(rewind(env, thread.reply1)).rejects.toThrow(
      "Message not found",
    );
  });

  it("refuses other users", async () => {
    const env = setup();
    const thread = await twoTurns(env);
    await expect(
      env.asStranger.mutation(api.conversations.rewindTo, {
        messageId: thread.ask2,
      }),
    ).rejects.toThrow("Unauthorized");
    expect(await messagesOf(env, thread.conversationId)).toHaveLength(4);
  });

  it("takes a long thread back in steps, newest changes first", async () => {
    const env = setup();
    const projectId = await seedProject(env, { "a.ts": "v0" });
    const conversationId = await seedConversation(env, projectId);
    const asks: Id<"messages">[] = [];
    for (let turn = 1; turn <= 40; turn++) {
      asks.push(
        await seedMessage(env, conversationId, projectId, {
          role: "user",
          content: `turn ${turn}`,
        }),
      );
      const reply = await seedMessage(env, conversationId, projectId);
      const doc = (await getDoc(env, reply))!;
      await seedCheckpoint(env, doc, "a.ts", { before: `v${turn - 1}` });
    }
    await writeFile(env, projectId, "a.ts", "v40");

    const first = await rewind(env, asks[0]);
    expect(first.done).toBe(false);
    // What is left still matches the file.
    const left = await messagesOf(env, conversationId);
    expect(left).toHaveLength(30);
    expect(await readFile(env, projectId, "a.ts")).toBe("v15");

    expect(await rewind(env, asks[0])).toMatchObject({
      done: true,
      content: "turn 1",
    });
    expect(await messagesOf(env, conversationId)).toEqual([]);
    expect(await readFile(env, projectId, "a.ts")).toBe("v0");
  });
});
