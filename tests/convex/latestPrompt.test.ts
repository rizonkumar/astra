import { beforeEach, describe, expect, it, vi } from "vitest";

import { api } from "../../convex/_generated/api";
import { promptStart } from "../../convex/lib/threads";
import { getDoc, seedConversation, seedMessage, seedProject } from "./seed";
import { setup } from "./setup";

const internalKey = ["test", "internal", "key"].join("-");
const PAGE = { paginationOpts: { numItems: 10, cursor: null } };

beforeEach(() => {
  vi.stubEnv("FLINT_CONVEX_INTERNAL_KEY", internalKey);
});

describe("promptStart", () => {
  it("keeps the start of a prompt on one line", () => {
    expect(promptStart("  Fix\n\n the   login ")).toBe("Fix the login");
    expect(promptStart(" \n ")).toBeUndefined();
    expect(promptStart("a".repeat(5000))).toHaveLength(200);
  });

  it("never ends in half an emoji", () => {
    expect(promptStart(`${"a".repeat(199)}😀`)).toBe("a".repeat(199));
  });
});

describe("a thread's latest prompt", () => {
  it("follows what is sent, and is in every list", async () => {
    const env = setup();
    const projectId = await seedProject(env);
    const conversationId = await seedConversation(env, projectId, {
      pinnedAt: 1,
    });
    for (const content of ["Fix the login", "Now on\na phone"]) {
      await env.t.mutation(api.system.startExchange, {
        internalKey,
        conversationId,
        content,
        mode: "agent",
      });
    }

    const latestPrompt = "Now on a phone";
    expect(await getDoc(env, conversationId)).toMatchObject({ latestPrompt });
    const [byProject, mine, pinned, board] = await Promise.all([
      env.asOwner.query(api.conversations.listByProject, {
        projectId,
        ...PAGE,
      }),
      env.asOwner.query(api.conversations.listMine, PAGE),
      env.asOwner.query(api.conversations.listPinned, {}),
      env.asOwner.query(api.threadBoard.board, {}),
    ]);
    // The Board has it for a running thread too, without reading its reply.
    for (const [thread] of [byProject.page, mine.page, pinned, board]) {
      expect(thread).toMatchObject({ _id: conversationId, latestPrompt });
    }
  });

  it("is read from the messages on the Board for older threads", async () => {
    const env = setup();
    const projectId = await seedProject(env);
    const conversationId = await seedConversation(env, projectId, {
      status: "completed",
    });
    await seedMessage(env, conversationId, projectId, {
      role: "user",
      content: "Fix the login",
    });
    await seedMessage(env, conversationId, projectId, { content: "Done" });
    const [thread] = await env.asOwner.query(api.threadBoard.board, {});
    expect(thread.latestPrompt).toBe("Fix the login");
    expect(thread.summary).toBe("Done");
  });
});
