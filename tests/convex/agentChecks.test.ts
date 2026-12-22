import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api } from "../../convex/_generated/api";
import {
  MAX_CHECKS_PER_RUN,
  MAX_COMMANDS_PER_RUN,
} from "../../convex/lib/commands";
import { getDoc, seedCheckpoint, seedConversation, seedProject } from "./seed";
import { setup } from "./setup";

const KEY = "test-internal-key";

beforeEach(() => {
  vi.stubEnv("FLINT_CONVEX_INTERNAL_KEY", KEY);
});
afterEach(() => {
  vi.unstubAllEnvs();
});

const seed = async () => {
  const env = setup();
  const projectId = await seedProject(env, { "a.ts": "now" });
  await env.asOwner.mutation(api.commands.heartbeat, { projectId });
  const conversationId = await seedConversation(env, projectId);
  const started = await env.t.mutation(api.system.startExchange, {
    internalKey: KEY,
    conversationId,
    content: "Do it",
    mode: "agent",
  });
  const messageId = started.assistantMessageId;
  const enqueue = (kind?: "check") =>
    env.t.mutation(api.commands.enqueue, {
      internalKey: KEY,
      projectId,
      messageId,
      runId: started.runId,
      command: kind ? "types" : "npm test",
      kind,
    });
  return { env, messageId, enqueue };
};

describe("the agent's type checks", () => {
  it("only go to a tab that knows them", async () => {
    const { env, enqueue } = await seed();
    const queued = await enqueue("check");
    if (queued.status !== "queued") throw new Error(queued.status);
    const { commandId } = queued;
    const claim = (kinds?: string[]) =>
      env.asOwner.mutation(api.commands.claim, { commandId, kinds });
    expect(await claim()).toBe(false);
    expect(await claim(["other"])).toBe(false);
    expect((await getDoc(env, commandId))?.status).toBe("queued");
    expect(await claim(["check"])).toBe(true);
  });

  it("have a budget of their own and don't count as commands", async () => {
    const { env, messageId, enqueue } = await seed();
    for (let i = 0; i < MAX_CHECKS_PER_RUN; i++) await enqueue("check");
    expect((await enqueue("check")).status).toBe("limit");
    for (let i = 0; i < MAX_COMMANDS_PER_RUN; i++) {
      expect((await enqueue()).status).toBe("queued");
    }
    expect((await enqueue()).status).toBe("limit");
    const summary = await env.asOwner.query(api.commands.summaryByMessage, {
      messageId,
    });
    expect(summary?.commands).toBe(MAX_COMMANDS_PER_RUN);
  });

  it("compare with the files as they were before the run", async () => {
    const { env, messageId } = await seed();
    const message = (await getDoc(env, messageId))!;
    await seedCheckpoint(env, message, "a.ts", { before: "old" });
    await seedCheckpoint(env, message, "new.ts", { existedBefore: false });
    await seedCheckpoint(env, message, "src", { isFolder: true });
    expect(
      await env.asOwner.query(api.checkpoints.beforeRun, { messageId }),
    ).toEqual([
      { path: "a.ts", before: "old" },
      { path: "new.ts", before: null },
    ]);
    await expect(
      env.asStranger.query(api.checkpoints.beforeRun, { messageId }),
    ).rejects.toThrow();
  });
});
