import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { getDoc, seedConversation, seedMessage, seedProject } from "./seed";
import { setup } from "./setup";

const internalKey = "test-internal-key";

beforeEach(() => {
  vi.stubEnv("FLINT_CONVEX_INTERNAL_KEY", internalKey);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

/** Two finished exchanges and a third being answered. */
const seedThread = async () => {
  const env = setup();
  const projectId = await seedProject(env);
  const conversationId = await seedConversation(env, projectId);
  const add = (role: "user" | "assistant", content: string) =>
    seedMessage(env, conversationId, projectId, { role, content });
  const ids: Id<"messages">[] = [];
  for (const [role, content] of [
    ["user", "one"],
    ["assistant", "first"],
    ["user", "two"],
    ["assistant", "second"],
    ["user", "three"],
    ["assistant", ""],
  ] as const) {
    ids.push(await add(role, content));
  }
  const save = (throughMessageId: Id<"messages">, summary: string) =>
    env.t.mutation(api.system.setThreadMemory, {
      internalKey,
      conversationId,
      throughMessageId,
      summary,
    });
  const history = (beforeMessageId?: Id<"messages">) =>
    env.t.query(api.system.getThreadHistory, {
      internalKey,
      conversationId,
      beforeMessageId,
    });
  return { env, projectId, conversationId, ids, save, history };
};

describe("thread memory", () => {
  it("gives a run the summary and only the messages after it", async () => {
    const { ids, save, history } = await seedThread();
    expect(await save(ids[1], "They said one.")).toBe(true);

    const thread = await history(ids[5]);
    expect(thread.summary).toBe("They said one.");
    expect(thread.messages.map((m) => m.content)).toEqual([
      "two",
      "second",
      "three",
    ]);
    expect(thread.canCompact).toBe(true);
  });

  it("hides the summary from a retry of a reply it covers", async () => {
    const { ids, save, history } = await seedThread();
    await save(ids[4], "Everything.");

    const thread = await history(ids[1]);
    expect(thread).toMatchObject({ summary: null, canCompact: false });
    expect(thread.messages.map((m) => m.content)).toEqual(["one"]);
  });

  it("never replaces a summary with an older one", async () => {
    const { env, conversationId, ids, save } = await seedThread();
    await save(ids[3], "Newer.");
    expect(await save(ids[1], "Older.")).toBe(false);
    expect((await getDoc(env, conversationId))?.memory?.summary).toBe("Newer.");
  });

  it("drops the summary when the thread is rewound into it", async () => {
    const { env, conversationId, ids, save } = await seedThread();
    await save(ids[3], "One and two.");
    await env.asOwner.mutation(api.conversations.rewindTo, {
      messageId: ids[2],
    });
    expect((await getDoc(env, conversationId))?.memory).toBeUndefined();
  });

  it("keeps the summary when the thread is rewound after it", async () => {
    const { env, conversationId, ids, save } = await seedThread();
    await save(ids[1], "One.");
    await env.asOwner.mutation(api.conversations.rewindTo, {
      messageId: ids[2],
    });
    expect((await getDoc(env, conversationId))?.memory?.summary).toBe("One.");
  });

  it("refuses a message from another thread", async () => {
    const { env, projectId, save } = await seedThread();
    const other = await seedConversation(env, projectId);
    const foreign = await seedMessage(env, other, projectId, {
      content: "elsewhere",
    });
    expect(await save(foreign, "Mixed up.")).toBe(false);
  });

  it("needs the internal key", async () => {
    const { env, conversationId } = await seedThread();
    await expect(
      env.t.query(api.system.getThreadHistory, {
        internalKey: "wrong",
        conversationId,
      }),
    ).rejects.toThrow();
  });
});
