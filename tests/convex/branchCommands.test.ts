import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { getDoc, seedConversation, seedProject } from "./seed";
import { setup } from "./setup";

const KEY = "test-internal-key";

beforeEach(() => {
  vi.stubEnv("FLINT_CONVEX_INTERNAL_KEY", KEY);
});
afterEach(() => {
  vi.unstubAllEnvs();
});

type Env = ReturnType<typeof setup>;

const startThread = async (
  env: Env,
  projectId: Id<"projects">,
  onBranch: boolean,
) => {
  const conversationId = await seedConversation(env, projectId, { onBranch });
  const started = await env.t.mutation(api.system.startExchange, {
    internalKey: KEY,
    conversationId,
    content: "Do it",
    mode: "agent",
  });
  return {
    branchId: started.branchId as Id<"branches">,
    run: { messageId: started.assistantMessageId, runId: started.runId },
  };
};

const seed = async (env: Env) => {
  const projectId = await seedProject(env, {
    "a.ts": "main",
    "b.ts": "main",
  });
  await env.asOwner.mutation(api.commands.heartbeat, { projectId });
  return { projectId, ...(await startThread(env, projectId, true)) };
};

describe("commands on a branch", () => {
  it("carries the thread's branch, and only that one", async () => {
    const env = setup();
    const { projectId, branchId, run } = await seed(env);
    const enqueue = (branch: Id<"branches"> | undefined) =>
      env.t.mutation(api.commands.enqueue, {
        internalKey: KEY,
        projectId,
        ...run,
        command: "npm test",
        branchId: branch,
      });

    const queued = await enqueue(branchId);
    if (queued.status !== "queued") throw new Error(queued.status);
    expect((await getDoc(env, queued.commandId))?.branchId).toBe(branchId);

    const other = await startThread(env, projectId, true);
    await expect(enqueue(other.branchId)).rejects.toThrow();
  });

  it("isn't handed to a tab that would run it on main", async () => {
    const env = setup();
    const { projectId, branchId, run } = await seed(env);
    const queued = await env.t.mutation(api.commands.enqueue, {
      internalKey: KEY,
      projectId,
      ...run,
      command: "npm test",
      branchId,
    });
    if (queued.status !== "queued") throw new Error(queued.status);
    const { commandId } = queued;
    const claim = (knowsBranches?: boolean) =>
      env.asOwner.mutation(api.commands.claim, { commandId, knowsBranches });
    expect(await claim()).toBe(false);
    expect((await getDoc(env, commandId))?.status).toBe("queued");
    expect(await claim(true)).toBe(true);
    expect(await claim(true)).toBe(false);
  });

  it("pages the branch's changes to its owner", async () => {
    const env = setup();
    const { projectId, branchId, run } = await seed(env);
    const args = { internalKey: KEY, projectId, branchId, run };
    await env.t.mutation(api.system.updateFile, {
      ...args,
      path: "a.ts",
      edits: [{ find: "main", replace: "branch" }],
    });
    await env.t.mutation(api.system.deleteFiles, { ...args, paths: ["b.ts"] });

    const page = (cursor: string | null) => ({
      branchId,
      paginationOpts: { numItems: 1, cursor },
    });
    const first = await env.asOwner.query(api.branches.layer, page(null));
    expect(first.page).toEqual([
      { path: "a.ts", kind: "file", content: "branch" },
    ]);
    const second = await env.asOwner.query(
      api.branches.layer,
      page(first.continueCursor),
    );
    expect(second.page).toMatchObject([{ path: "b.ts", kind: "deleted" }]);
    await expect(env.t.query(api.branches.layer, page(null))).rejects.toThrow();
    await expect(
      env.t
        .withIdentity({ subject: "someone-else" })
        .query(api.branches.layer, page(null)),
    ).rejects.toThrow();

    // A preview keeps watching a branch that gets merged or discarded.
    const live = { ...page(null), live: true };
    await env.t.run((ctx) => ctx.db.patch(branchId, { status: "discarded" }));
    await expect(
      env.asOwner.query(api.branches.layer, page(null)),
    ).rejects.toThrow();
    expect(await env.asOwner.query(api.branches.layer, live)).toMatchObject({
      page: [],
      isDone: true,
    });
  });
});
