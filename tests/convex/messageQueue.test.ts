import { describe, expect, it, vi } from "vitest";

import { api, internal } from "../../convex/_generated/api";
import { seedConversation, seedMessage, seedProject } from "./seed";
import { OWNER, setup, STRANGER } from "./setup";

vi.stubEnv("FLINT_CONVEX_INTERNAL_KEY", "key");

type Env = ReturnType<typeof setup>;

const key = () => {
  vi.stubEnv("FLINT_CONVEX_INTERNAL_KEY", "key");
  return "key";
};

const start = async () => {
  const env = setup();
  const projectId = await seedProject(env);
  const conversationId = await seedConversation(env, projectId);
  return { env, projectId, conversationId };
};

const add = (
  env: Env,
  conversationId: Awaited<ReturnType<typeof start>>["conversationId"],
  content: string,
  extra: Partial<typeof api.queue.enqueue._args> = {},
) =>
  env.t.mutation(api.queue.enqueue, {
    internalKey: key(),
    conversationId,
    userId: OWNER,
    content,
    mode: "agent",
    ...extra,
  });

const next = (
  env: Env,
  conversationId: Awaited<ReturnType<typeof start>>["conversationId"],
) => env.t.query(api.queue.next, { internalKey: key(), conversationId });

describe("the message queue", () => {
  it("sends nothing while a reply runs, then the oldest as its queuer", async () => {
    const { env, projectId, conversationId } = await start();
    const reply = await seedMessage(env, conversationId, projectId, {
      status: "processing",
      runId: "r",
    });
    const first = await add(env, conversationId, "one");
    await add(env, conversationId, "two");
    expect(await next(env, conversationId)).toBeNull();
    expect(
      await env.t.mutation(api.queue.send, {
        internalKey: key(),
        id: first,
        content: "one",
      }),
    ).toBeNull();

    // Stopped and failed replies free the thread too, as before.
    await env.t.run((ctx) => ctx.db.patch(reply, { status: "cancelled" }));
    expect((await next(env, conversationId))?._id).toBe(first);
    const started = await env.t.mutation(api.queue.send, {
      internalKey: key(),
      id: first,
      content: "one",
    });
    const sent = await env.t.run((ctx) =>
      ctx.db.get(started!.assistantMessageId),
    );
    expect(sent).toMatchObject({ userId: OWNER, status: "processing" });
    const left = await env.asOwner.query(api.queue.list, { conversationId });
    expect(left.map((item) => item.content)).toEqual(["two"]);
    // Its reply now runs, so the next one waits.
    expect(await next(env, conversationId)).toBeNull();
  });

  it("keeps order behind a failed or held message and can be edited", async () => {
    const { env, conversationId } = await start();
    const first = await add(env, conversationId, "one");
    await add(env, conversationId, "two");
    await env.t.mutation(api.queue.fail, {
      internalKey: key(),
      id: first,
      error: "No key",
    });
    expect(await next(env, conversationId)).toBeNull();

    const change = (action: "edit" | "hold" | "release", content?: string) =>
      env.t.mutation(api.queue.update, {
        internalKey: key(),
        id: first,
        userId: OWNER,
        action,
        content,
      });
    await change("hold");
    await change("edit", " changed ");
    expect((await next(env, conversationId))?.content).toBe("changed");
    await change("hold");
    expect(await next(env, conversationId)).toBeNull();
    await change("release");
    // Edited since it was picked up: the old text never goes out.
    expect(
      await env.t.mutation(api.queue.send, {
        internalKey: key(),
        id: first,
        content: "one",
      }),
    ).toBeNull();
  });

  it("is private to its queuer and needs edit access", async () => {
    const { env, conversationId } = await start();
    const id = await add(env, conversationId, "mine");
    await expect(
      add(env, conversationId, "theirs", { userId: STRANGER }),
    ).rejects.toThrow("view this project");
    await expect(
      env.asStranger.query(api.queue.list, { conversationId }),
    ).rejects.toThrow();
    expect(
      await env.t.mutation(api.queue.remove, {
        internalKey: key(),
        id,
        userId: STRANGER,
      }),
    ).toBeNull();
  });

  it("claims attached files and deletes them with a removed message", async () => {
    vi.useFakeTimers();
    const { env, projectId, conversationId } = await start();
    const storageId = await env.t.run((ctx) =>
      ctx.storage.store(new Blob(["notes"], { type: "text/plain" })),
    );
    await env.asOwner.mutation(api.conversations.registerAttachment, {
      projectId,
      storageId,
    });
    const file = {
      storageId,
      mimeType: "text/plain",
      name: "notes.txt",
      size: 5,
    };
    await expect(
      add(env, conversationId, "", {
        attachments: [{ ...file, name: ".env" }],
      }),
    ).rejects.toThrow("secrets");
    const id = await add(env, conversationId, "", { attachments: [file] });

    // Waiting days doesn't lose the file.
    vi.setSystemTime(Date.now() + 2 * 24 * 60 * 60 * 1000);
    await env.t.mutation(internal.storage.removeUnused, {});
    const blob = () => env.t.run((ctx) => ctx.db.system.get(storageId));
    expect(await blob()).not.toBeNull();

    await env.t.mutation(api.queue.remove, {
      internalKey: key(),
      id,
      userId: OWNER,
    });
    expect(await blob()).toBeNull();
    vi.useRealTimers();
  });

  it("goes with the access of whoever queued it", async () => {
    const { env, projectId, conversationId } = await start();
    await env.t.run((ctx) =>
      ctx.db.insert("projectMembers", {
        projectId,
        userId: STRANGER,
        role: "editor",
        name: "Stranger",
      }),
    );
    const mine = await add(env, conversationId, "mine");
    const theirs = await add(env, conversationId, "theirs", {
      userId: STRANGER,
    });
    // A drop that raced something else leaves those who may still edit.
    await env.t.mutation(api.queue.drop, { internalKey: key(), id: mine });
    await env.asOwner.mutation(api.members.setRole, {
      projectId,
      userId: STRANGER,
      role: "viewer",
    });
    const rows = await env.t.run((ctx) =>
      ctx.db.query("queuedMessages").collect(),
    );
    expect(rows.map((row) => row._id)).toEqual([mine]);
    expect(await env.t.run((ctx) => ctx.db.get(theirs))).toBeNull();
  });

  it("does not send by itself after its thread is restored", async () => {
    const { env, conversationId } = await start();
    await add(env, conversationId, "old");
    await env.asOwner.mutation(api.conversations.remove, {
      id: conversationId,
    });
    expect(await next(env, conversationId)).toBeNull();
    await env.asOwner.mutation(api.trash.restoreThread, { id: conversationId });
    expect(await next(env, conversationId)).toBeNull();
    const [item] = await env.asOwner.query(api.queue.list, { conversationId });
    expect(item).toMatchObject({ content: "old", failed: true });
  });

  it("pages the periodic check past messages that can't go", async () => {
    const { env, projectId, conversationId } = await start();
    const later = await seedConversation(env, projectId);
    await env.t.run(async (ctx) => {
      for (let i = 0; i < 201; i++) {
        await ctx.db.insert("queuedMessages", {
          conversationId: i < 200 ? conversationId : later,
          projectId,
          userId: OWNER,
          content: "x",
          mode: "agent",
          failed: false,
        });
      }
    });
    const first = await env.t.query(api.queue.waiting, {
      internalKey: key(),
      cursor: null,
    });
    const second = await env.t.query(api.queue.waiting, {
      internalKey: key(),
      cursor: first.cursor,
    });
    expect(second.threads).toContain(later);
  });
});
