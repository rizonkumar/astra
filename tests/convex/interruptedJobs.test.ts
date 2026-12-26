import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { api, internal } from "../../convex/_generated/api";
import type { Doc } from "../../convex/_generated/dataModel";
import { getDoc, seedProject } from "./seed";
import { OWNER, setup } from "./setup";

const MINUTE = 60_000;

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

/** Projects with a sync, an import and a deploy that began `minutes` ago. */
const seed = async (minutes: number) => {
  const env = setup();
  const then = Date.now() - minutes * MINUTE;
  const add = async (fields: Partial<Doc<"projects">>) => {
    const projectId = await seedProject(env);
    await env.t.run((ctx) =>
      ctx.db.patch(projectId, { updatedAt: then, ...fields }),
    );
    return projectId;
  };
  const synced = await add({
    git: {
      owner: "acme",
      repo: "app",
      branch: "main",
      sync: { operation: "pull", state: "running", startedAt: then, id: "a" },
    },
  });
  const imported = await add({ importStatus: "importing" });
  const deployed = await add({});
  await env.t.run((ctx) =>
    ctx.db.insert("deployments", {
      projectId: deployed,
      ownerId: OWNER,
      target: "vercel",
      name: "site",
      framework: "vite",
      status: "building",
      createdAt: then,
      updatedAt: then,
    }),
  );
  await env.t.mutation(internal.git.endInterrupted, {});
  await env.t.finishAllScheduledFunctions(vi.runAllTimers);
  const status = await env.asOwner.query(api.git.status, { projectId: synced });
  const [deploy] = await env.asOwner.query(api.deployments.list, {
    projectId: deployed,
  });
  return {
    sync: status.connected ? status.sync?.state : null,
    importStatus: (await getDoc(env, imported))?.importStatus,
    deploy: deploy.status,
  };
};

it("ends the jobs that died before they could end by themselves", async () => {
  expect(await seed(24 * 60)).toEqual({
    sync: "failed",
    importStatus: "completed",
    deploy: "error",
  });
});

it("leaves the ones that may still be at it", async () => {
  expect(await seed(10)).toEqual({
    sync: "running",
    importStatus: "importing",
    deploy: "building",
  });
});

it("goes through every project", async () => {
  const env = setup();
  const ids = await env.t.run((ctx) =>
    Promise.all(
      Array.from({ length: 120 }, () =>
        ctx.db.insert("projects", {
          name: "p",
          ownerId: OWNER,
          importStatus: "importing",
          updatedAt: Date.now() - 120 * MINUTE,
        }),
      ),
    ),
  );
  await env.t.mutation(internal.git.endInterrupted, {});
  await env.t.finishAllScheduledFunctions(vi.runAllTimers);
  const last = await getDoc(env, ids[119]);
  expect(last?.importError).toContain("interrupted");
});
