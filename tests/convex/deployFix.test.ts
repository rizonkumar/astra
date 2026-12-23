import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api } from "../../convex/_generated/api";
import type { Doc } from "../../convex/_generated/dataModel";
import { seedMessage, seedProject } from "./seed";
import { OWNER, setup } from "./setup";

const KEY = "test-internal-key";

beforeEach(() => vi.stubEnv("FLINT_CONVEX_INTERNAL_KEY", KEY));
afterEach(() => vi.unstubAllEnvs());

const seed = async () => {
  const env = setup();
  const projectId = await seedProject(env);
  const deploy = async (status: Doc<"deployments">["status"] = "error") => {
    const id = await env.t.mutation(api.deployments.createForServer, {
      internalKey: KEY,
      projectId,
      ownerId: OWNER,
      target: "vercel",
      name: "site",
      framework: "vite",
      includeEnv: true,
      settings: {
        framework: "vite",
        buildCommand: "npm run build",
        outputDirectory: "dist",
        installCommand: "",
      },
    });
    await env.t.mutation(api.deployments.updateForServer, {
      internalKey: KEY,
      id,
      status,
      failure: status === "error" ? "build" : undefined,
    });
    return id;
  };
  const patchThread = (
    id: Doc<"conversations">["_id"],
    fields: Partial<Doc<"conversations">>,
  ) => env.t.run((ctx) => ctx.db.patch(id, fields));
  return { env, projectId, deploy, patchThread };
};

describe("fixing a failed deploy", () => {
  it("keeps what is needed to deploy again and the log's state", async () => {
    const { env, projectId, deploy } = await seed();
    const id = await deploy();
    await env.t.mutation(api.deployments.updateForServer, {
      internalKey: KEY,
      id,
      log: "Error: x",
      logState: "ready",
    });
    const [row] = await env.asOwner.query(api.deployments.list, { projectId });
    expect(row).toMatchObject({
      status: "error",
      failure: "build",
      log: "Error: x",
      logState: "ready",
      includeEnv: true,
      settings: { buildCommand: "npm run build" },
    });
  });

  it("follows the thread from the request to the end of its run", async () => {
    const { env, projectId, deploy, patchThread } = await seed();
    const id = await deploy();
    const state = () => env.asOwner.query(api.deployments.fixState, { id });
    expect(await state()).toBeNull();

    const threadId = await env.asOwner.mutation(api.deployments.startFix, {
      id,
    });
    expect(await state()).toEqual({ threadId, state: "waiting" });
    await new Promise((resolve) => setTimeout(resolve, 2));
    await seedMessage(env, threadId, projectId, { role: "user" });
    for (const [status, expected] of [
      ["processing", "working"],
      ["completed", "done"],
      ["failed", "stopped"],
      ["cancelled", "stopped"],
    ] as const) {
      await patchThread(threadId, { status });
      expect((await state())?.state).toBe(expected);
    }
    await patchThread(threadId, { deletedAt: Date.now() });
    expect(await state()).toBeNull();
  });

  it("goes on in the thread of the last fix, unless it left the main files", async () => {
    const { env, deploy, patchThread } = await seed();
    const fix = async () =>
      env.asOwner.mutation(api.deployments.startFix, { id: await deploy() });
    const first = await fix();
    expect(await fix()).toBe(first);
    await patchThread(first, { onBranch: true });
    const second = await fix();
    expect(second).not.toBe(first);
    await patchThread(second, { archivedAt: Date.now() });
    expect([first, second]).not.toContain(await fix());
  });

  it("is refused for others and for deploys that didn't fail", async () => {
    const { env, deploy } = await seed();
    const id = await deploy();
    await expect(
      env.asStranger.mutation(api.deployments.startFix, { id }),
    ).rejects.toThrow();
    await env.asOwner.mutation(api.deployments.startFix, { id });
    expect(
      await env.asStranger.query(api.deployments.fixState, { id }),
    ).toBeNull();
    const ready = await deploy("ready");
    await expect(
      env.asOwner.mutation(api.deployments.startFix, { id: ready }),
    ).rejects.toThrow("didn't fail");
  });
});
