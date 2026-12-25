import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api } from "../../convex/_generated/api";
import { seedProject } from "./seed";
import { OWNER, setup } from "./setup";

const KEY = "test-internal-key";
const MINUTE = 60_000;

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubEnv("FLINT_CONVEX_INTERNAL_KEY", KEY);
});
afterEach(() => vi.useRealTimers());

const seed = async () => {
  const env = setup();
  const projectId = await seedProject(env);
  const start = () =>
    env.t.mutation(api.deployments.createForServer, {
      internalKey: KEY,
      projectId,
      ownerId: OWNER,
      target: "vercel",
      name: "site",
      framework: "vite",
    });
  const wait = async (minutes: number) => {
    vi.advanceTimersByTime(minutes * MINUTE);
    await env.t.finishInProgressScheduledFunctions();
  };
  const states = async () =>
    (await env.asOwner.query(api.deployments.list, { projectId })).map(
      ({ status }) => status,
    );
  const update = (
    id: Awaited<ReturnType<typeof start>>,
    status: "building" | "ready",
  ) =>
    env.t.mutation(api.deployments.updateForServer, {
      internalKey: KEY,
      id,
      status,
    });
  return { start, wait, states, update };
};

describe("a deploy whose job died", () => {
  it("ends as failed, so another one isn't kept waiting", async () => {
    const { start, wait, states, update } = await seed();
    await update(await start(), "building");
    await wait(16);
    expect(await states()).toEqual(["error"]);
  });

  it("isn't one that still hears from its host, or waits for it", async () => {
    const { start, wait, states, update } = await seed();
    const first = await start();
    await wait(1);
    const second = await start();
    await wait(9);
    await update(first, "building");
    await wait(10);
    expect(await states()).toEqual(["queued", "building"]);
    await update(first, "ready");
    await update(second, "ready");
    await wait(60);
    expect(await states()).toEqual(["ready", "ready"]);
  });
});
