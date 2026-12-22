import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api, internal } from "../../convex/_generated/api";
import { seedProject } from "./seed";
import { OWNER, setup } from "./setup";

const KEY = "test-internal-key";

beforeEach(() => {
  vi.stubEnv("FLINT_CONVEX_INTERNAL_KEY", KEY);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

const seed = async () => {
  const env = setup();
  const projectId = await seedProject(env);
  const set = (names: string[], ownerId = OWNER, internalKey = KEY) =>
    env.t.mutation(api.projectEnv.setForServer, {
      internalKey,
      ownerId,
      projectId,
      names,
      encrypted: "v1:iv:cipher:tag",
    });
  return { env, projectId, set };
};

describe("project environment variables", () => {
  it("shows the owner names only, and nobody else anything", async () => {
    const { env, projectId, set } = await seed();
    await set(["API_KEY"]);
    const mine = await env.asOwner.query(api.projectEnv.summary, { projectId });
    expect(mine).toMatchObject({ names: ["API_KEY"] });
    expect(JSON.stringify(mine)).not.toContain("cipher");
    await expect(
      env.asStranger.query(api.projectEnv.summary, { projectId }),
    ).rejects.toThrow();
    await expect(
      env.t.query(api.projectEnv.summary, { projectId }),
    ).rejects.toThrow();
  });

  it("gives and takes the payload only with the internal key, for the owner", async () => {
    const { env, projectId, set } = await seed();
    await expect(set(["A"], OWNER, "wrong")).rejects.toThrow();
    await expect(set(["A"], "someone-else")).rejects.toThrow("not found");
    await expect(
      env.asOwner.query(api.projectEnv.getForServer, {
        internalKey: "wrong",
        projectId,
      }),
    ).rejects.toThrow();
  });

  it("replaces them as a whole, and removes the row with the last one", async () => {
    const { env, projectId, set } = await seed();
    await set(["A", "B"]);
    await set(["B"]);
    expect(
      await env.asOwner.query(api.projectEnv.summary, { projectId }),
    ).toMatchObject({ names: ["B"] });
    await set([]);
    expect(
      await env.asOwner.query(api.projectEnv.summary, { projectId }),
    ).toBeNull();
  });

  it("goes away with the project", async () => {
    const { env, projectId, set } = await seed();
    await set(["A"]);
    await env.t.mutation(internal.projects.removeContents, { projectId });
    const left = await env.t.run((ctx) => ctx.db.query("projectEnv").collect());
    expect(left).toEqual([]);
  });
});
