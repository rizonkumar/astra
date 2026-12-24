import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { seedProject } from "./seed";
import { setup } from "./setup";

const KEY = "test-internal-key";

beforeEach(() => {
  vi.stubEnv("FLINT_CONVEX_INTERNAL_KEY", KEY);
});
afterEach(() => {
  vi.unstubAllEnvs();
});

type Env = ReturnType<typeof setup>;

const connected = async (env: Env) => {
  const projectId = await seedProject(env);
  await env.t.mutation(api.git.connect, {
    internalKey: KEY,
    projectId,
    owner: "acme",
    repo: "app",
    branch: "main",
  });
  return projectId;
};

const start = (env: Env, projectId: Id<"projects">, id?: string) =>
  env.t.mutation(api.git.startSync, {
    internalKey: KEY,
    projectId,
    operation: "push",
    id,
  });
const finish = (env: Env, projectId: Id<"projects">, headSha: string) =>
  env.t.mutation(api.git.finishSync, { internalKey: KEY, projectId, headSha });
const fail = (env: Env, projectId: Id<"projects">, error: string) =>
  env.t.mutation(api.git.failSync, { internalKey: KEY, projectId, error });

const resultOf = async (env: Env, projectId: Id<"projects">) => {
  const status = await env.asOwner.query(api.git.status, { projectId });
  return status.connected ? status.lastResult : null;
};

describe("how a push ended", () => {
  it("is kept under the id it was asked for with", async () => {
    const env = setup();
    const projectId = await connected(env);
    await start(env, projectId, "a");
    expect(await resultOf(env, projectId)).toBeUndefined();
    await finish(env, projectId, "sha-a");
    expect(await resultOf(env, projectId)).toEqual({
      id: "a",
      headSha: "sha-a",
    });
    // The background job tries its last step again.
    await finish(env, projectId, "sha-a");
    expect(await resultOf(env, projectId)).toMatchObject({ id: "a" });
  });

  it("outlives a dismissed error, and a sync without an id", async () => {
    const env = setup();
    const projectId = await connected(env);
    await start(env, projectId, "b");
    await fail(env, projectId, "Pull first.");
    await env.asOwner.mutation(api.git.dismissSyncError, { projectId });
    await start(env, projectId);
    await finish(env, projectId, "sha-c");
    expect(await resultOf(env, projectId)).toEqual({
      id: "b",
      error: "Pull first.",
    });
  });
});
