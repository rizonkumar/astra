import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { gitBlobSha } from "../../convex/lib/git";
import { getDoc, readFile, seedProject, writeFile } from "./seed";
import { setup } from "./setup";

const KEY = "test-internal-key";
const PATH = "app.ts";

beforeEach(() => {
  vi.stubEnv("FLINT_CONVEX_INTERNAL_KEY", KEY);
});
afterEach(() => {
  vi.unstubAllEnvs();
});

type Env = ReturnType<typeof setup>;

const pull = async (env: Env, projectId: Id<"projects">, content: string) => {
  await env.t.mutation(api.git.applyRemote, {
    internalKey: KEY,
    projectId,
    entries: [{ path: PATH, sha: await gitBlobSha(content), content }],
    force: false,
  });
  // An edit in the pull's own millisecond wouldn't count as made after it.
  await new Promise((resolve) => setTimeout(resolve, 5));
};

/** A connected project whose file changed here and on GitHub. */
const conflicted = async (env: Env) => {
  const projectId = await seedProject(env);
  await env.t.mutation(api.git.connect, {
    internalKey: KEY,
    projectId,
    owner: "acme",
    repo: "app",
    branch: "main",
  });
  await pull(env, projectId, "base\n");
  await writeFile(env, projectId, PATH, "mine\n");
  await pull(env, projectId, "theirs\n");
  return projectId;
};

const diff = (env: Env, projectId: Id<"projects">) =>
  env.asOwner.query(api.git.fileDiff, { projectId, path: PATH });

describe("conflicts with GitHub", () => {
  it("remember what both sides started from, also after another pull", async () => {
    const env = setup();
    const projectId = await conflicted(env);
    const mergeBaseSha = await gitBlobSha("base\n");
    expect(await diff(env, projectId)).toMatchObject({
      conflict: true,
      current: "mine\n",
      baseSha: await gitBlobSha("theirs\n"),
      mergeBaseSha,
    });
    await pull(env, projectId, "theirs again\n");
    expect(await diff(env, projectId)).toMatchObject({
      baseSha: await gitBlobSha("theirs again\n"),
      mergeBaseSha,
    });
  });

  it("are over when the file was edited into GitHub's version", async () => {
    const env = setup();
    const projectId = await conflicted(env);
    const finish = () =>
      env.t.mutation(api.git.finishSync, { internalKey: KEY, projectId });
    const status = () => env.asOwner.query(api.git.status, { projectId });
    await finish();
    expect(await status()).toMatchObject({ conflictCount: 1 });
    await writeFile(env, projectId, PATH, "theirs\n");
    await finish();
    expect(await status()).toMatchObject({ conflictCount: 0 });
  });

  it("are settled by a merged text, for the owner only", async () => {
    const env = setup();
    const projectId = await conflicted(env);
    const file = {
      projectId,
      path: PATH,
      content: "both\n",
      current: "mine\n",
      baseSha: await gitBlobSha("theirs\n"),
    };
    const status = () => env.asOwner.query(api.git.status, { projectId });
    expect(await status()).toMatchObject({ conflictCount: 1 });
    await expect(
      env.asStranger.mutation(api.git.resolveMerged, file),
    ).rejects.toThrow();
    await env.asOwner.mutation(api.git.resolveMerged, file);
    expect(await status()).toMatchObject({ conflictCount: 0 });
    expect(await readFile(env, projectId, PATH)).toBe("both\n");
    expect((await getDoc(env, projectId))?.git?.conflicts).toEqual([]);

    // The next conflict starts from what was merged in, not the first base.
    await pull(env, projectId, "theirs later\n");
    expect(await diff(env, projectId)).toMatchObject({
      conflict: true,
      mergeBaseSha: await gitBlobSha("theirs\n"),
    });
  });

  it("refuse a text merged from a version that changed since", async () => {
    const env = setup();
    const projectId = await conflicted(env);
    await writeFile(env, projectId, PATH, "mine, newer\n");
    await expect(
      env.asOwner.mutation(api.git.resolveMerged, {
        projectId,
        path: PATH,
        content: "both\n",
        current: "mine\n",
        baseSha: await gitBlobSha("theirs\n"),
      }),
    ).rejects.toThrow("changed while you were merging");
    expect(await readFile(env, projectId, PATH)).toBe("mine, newer\n");
  });

  it("can't be pushed until they are settled", async () => {
    const env = setup();
    const projectId = await conflicted(env);
    const push = () =>
      env.t.mutation(api.git.startSync, {
        internalKey: KEY,
        projectId,
        operation: "push",
        paths: [PATH],
      });
    await expect(push()).rejects.toThrow("Settle the conflict in app.ts");
    await env.asOwner.mutation(api.git.keepMine, { projectId, path: PATH });
    expect(await push()).toBe(true);
  });
});
