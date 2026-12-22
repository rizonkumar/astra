import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { getDoc, seedProject } from "./seed";
import { OWNER, setup } from "./setup";

const internalKey = "test-internal-key";
/** A Tuesday. */
const NOW = Date.parse("2026-12-22T08:00:00Z");
const HOUR = 60 * 60_000;

beforeEach(() => {
  vi.stubEnv("FLINT_CONVEX_INTERNAL_KEY", internalKey);
  vi.useFakeTimers({ now: NOW });
});
afterEach(() => vi.useRealTimers());

const task = (projectId: Id<"projects">) => ({
  projectId,
  name: "Update dependencies",
  prompt: "Update them",
  every: "day" as const,
  weekday: 1,
  minute: 9 * 60,
  timeZone: "UTC",
  openPr: true,
});

const seed = async () => {
  const env = setup();
  const projectId = await seedProject(env);
  const id = await env.asOwner.mutation(api.schedules.save, task(projectId));
  const get = async () =>
    (await env.asOwner.query(api.schedules.list, { projectId }))[0];
  const claim = () => env.t.mutation(api.schedules.claimDue, { internalKey });
  const start = (runKey: string) =>
    env.t.mutation(api.schedules.startThread, { internalKey, id, runKey });
  return { env, projectId, id, get, claim, start };
};

describe("schedules", () => {
  it("are claimed once when due, and not while paused", async () => {
    const { env, id, get, claim } = await seed();
    expect((await get()).nextRunAt).toBe(NOW + HOUR);
    // Not on GitHub, so there is nowhere to open a pull request.
    expect((await get()).openPr).toBe(false);
    expect(await claim()).toEqual([]);

    // Two days late: one run, not two.
    vi.setSystemTime(NOW + 49 * HOUR);
    expect(await claim()).toEqual([id]);
    expect(await claim()).toEqual([]);
    expect((await get()).nextRunAt).toBe(NOW + 73 * HOUR);

    await env.asOwner.mutation(api.schedules.setPaused, { id, paused: true });
    vi.setSystemTime(NOW + 200 * HOUR);
    expect(await claim()).toEqual([]);
    await env.asOwner.mutation(api.schedules.setPaused, { id, paused: false });
    expect((await get()).nextRunAt).toBe(NOW + 217 * HOUR);
  });

  it("start one thread per run, on a branch", async () => {
    const { env, start, get } = await seed();
    const threadId = await start("run-1");
    expect(await start("run-1")).toBe(threadId);
    expect(await getDoc(env, threadId!)).toMatchObject({
      title: "Update dependencies",
      ownerId: OWNER,
      onBranch: true,
    });

    await env.t.run((ctx) => ctx.db.patch(threadId!, { status: "processing" }));
    expect(await start("run-2")).toBeNull();
    await env.t.run((ctx) => ctx.db.patch(threadId!, { status: "completed" }));
    expect(await start("run-2")).not.toBe(threadId);
    expect((await get()).lastRunAt).toBeGreaterThanOrEqual(NOW);
  });

  it("don't run for a deleted project", async () => {
    const { env, projectId, claim, start } = await seed();
    await env.asOwner.mutation(api.projects.remove, { id: projectId });
    vi.setSystemTime(NOW + 2 * HOUR);
    expect(await claim()).toEqual([]);
    expect(await start("run-1")).toBeNull();
  });

  it("belong to the project's owner, with a valid time", async () => {
    const { env, projectId, id } = await seed();
    const { asStranger, asOwner } = env;
    await expect(
      asStranger.query(api.schedules.list, { projectId }),
    ).rejects.toThrow();
    await expect(
      asStranger.mutation(api.schedules.save, task(projectId)),
    ).rejects.toThrow();
    await expect(
      asStranger.mutation(api.schedules.setPaused, { id, paused: true }),
    ).rejects.toThrow();
    await expect(
      asStranger.mutation(api.schedules.remove, { id }),
    ).rejects.toThrow();
    for (const wrong of [
      { minute: 1440 },
      { weekday: 7 },
      { timeZone: "Mars/Base" },
      { name: " " },
      { modelRef: "nonsense" },
    ]) {
      await expect(
        asOwner.mutation(api.schedules.save, { ...task(projectId), ...wrong }),
      ).rejects.toThrow();
    }
  });
});
