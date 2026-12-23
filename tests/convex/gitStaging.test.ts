import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { gitBlobSha } from "../../convex/lib/git";
import {
  isStagedWhole,
  splitChanges,
} from "../../src/features/source-control/lib/staging";
import { readFile, seedProject, writeFile } from "./seed";
import { setup } from "./setup";

const KEY = "test-internal-key";
const PATH = "app.ts";
const BASE = "one\r\ntwo\r\nthree";

beforeEach(() => {
  vi.stubEnv("FLINT_CONVEX_INTERNAL_KEY", KEY);
});
afterEach(() => {
  vi.unstubAllEnvs();
});

type Env = ReturnType<typeof setup>;

const tick = () => new Promise((resolve) => setTimeout(resolve, 5));

const pull = async (env: Env, projectId: Id<"projects">, content: string) => {
  await env.t.mutation(api.git.applyRemote, {
    internalKey: KEY,
    projectId,
    entries: [{ path: PATH, sha: await gitBlobSha(content), content }],
    force: false,
  });
  await tick();
};

/** A synced file edited since, with `staged` of it staged. */
const partly = async (env: Env, staged: string) => {
  const projectId = await seedProject(env);
  await env.t.mutation(api.git.connect, {
    internalKey: KEY,
    projectId,
    owner: "acme",
    repo: "app",
    branch: "main",
  });
  await pull(env, projectId, BASE);
  await writeFile(env, projectId, PATH, "ONE\r\ntwo\r\nTHREE");
  await env.asOwner.mutation(api.git.stageContent, {
    projectId,
    path: PATH,
    content: staged,
    baseSha: await gitBlobSha(BASE),
    previous: null,
  });
  return projectId;
};

const state = async (env: Env, projectId: Id<"projects">) =>
  (await env.asOwner.query(api.git.staged, { projectId }))[0];

const read = (env: Env, projectId: Id<"projects">) =>
  env.t.query(api.git.readStaged, { internalKey: KEY, projectId });

const STAGED = "ONE\r\ntwo\r\nthree";

describe("staging part of a file", () => {
  it("keeps the staged text when the file changes afterwards", async () => {
    const env = setup();
    const projectId = await partly(env, STAGED);
    await writeFile(env, projectId, PATH, "someone else's text");
    expect(await state(env, projectId)).toMatchObject({
      hasStaged: true,
      hasUnstaged: true,
      stale: false,
    });
    expect(await read(env, projectId)).toMatchObject([{ content: STAGED }]);
  });

  it("refuses a second tab's out-of-date step, and strangers", async () => {
    const env = setup();
    const projectId = await partly(env, STAGED);
    const step = {
      projectId,
      path: PATH,
      content: BASE,
      baseSha: await gitBlobSha(BASE),
      previous: null,
    };
    await expect(
      env.asOwner.mutation(api.git.stageContent, step),
    ).rejects.toThrow("changed in the meantime");
    await expect(
      env.asStranger.mutation(api.git.stageContent, {
        ...step,
        previous: STAGED,
      }),
    ).rejects.toThrow();
    await expect(
      env.asStranger.query(api.git.staged, { projectId }),
    ).rejects.toThrow();
  });

  it("leaves the rest a change after the staged part is pushed", async () => {
    const env = setup();
    const projectId = await partly(env, STAGED);
    await env.t.mutation(api.git.recordPush, {
      internalKey: KEY,
      projectId,
      entries: [
        { path: PATH, blobSha: await gitBlobSha(STAGED), fileUpdatedAt: 0 },
      ],
    });
    expect(await read(env, projectId)).toEqual([]);
    expect(await env.asOwner.action(api.git.changes, { projectId })).toEqual([
      expect.objectContaining({ path: PATH, kind: "modified" }),
    ]);
  });

  it("is out of date once a pull brings another version", async () => {
    const env = setup();
    const projectId = await partly(env, STAGED);
    await pull(env, projectId, "from GitHub");
    expect(await state(env, projectId)).toMatchObject({
      stale: true,
      hasStaged: false,
    });
    expect(await read(env, projectId)).toMatchObject([{ stale: true }]);
  });

  it("can drop the unstaged edits and keep the staged ones", async () => {
    const env = setup();
    const projectId = await partly(env, STAGED);
    await env.asOwner.mutation(api.git.discardUnstaged, {
      projectId,
      path: PATH,
    });
    expect(await readFile(env, projectId, PATH)).toBe(STAGED);
    expect(await state(env, projectId)).toMatchObject({
      hasStaged: true,
      hasUnstaged: false,
    });
  });

  it("is forgotten by a discard and by disconnecting", async () => {
    const env = setup();
    const projectId = await partly(env, STAGED);
    await env.t.mutation(api.git.applyRemote, {
      internalKey: KEY,
      projectId,
      entries: [{ path: PATH, sha: await gitBlobSha(BASE), content: BASE }],
      force: true,
    });
    expect(await state(env, projectId)).toBeUndefined();

    const other = await partly(env, STAGED);
    await env.asOwner.mutation(api.git.disconnect, { projectId: other });
    expect(await state(env, other)).toBeUndefined();
  });
});

/** What the panel lists, as it works it out after a reload or in a second tab. */
const lists = async (env: Env, projectId: Id<"projects">) => {
  const [changes, parts, held] = await Promise.all([
    env.asOwner.action(api.git.changes, { projectId }),
    env.asOwner.query(api.git.staged, { projectId }),
    env.asOwner.query(api.git.held, { projectId }),
  ]);
  const { staged, pending } = splitChanges(changes, parts, (change) =>
    isStagedWhole(change.path, new Set(held), new Set()),
  );
  return {
    staged: staged.map((change) => change.path),
    pending: pending.map((change) => change.path),
  };
};

const pushStaged = async (env: Env, projectId: Id<"projects">) =>
  env.t.mutation(api.git.recordPush, {
    internalKey: KEY,
    projectId,
    entries: [
      { path: PATH, blobSha: await gitBlobSha(STAGED), fileUpdatedAt: 0 },
    ],
  });

describe("what was left out of a commit", () => {
  it("stays unstaged after a partial commit", async () => {
    const env = setup();
    const projectId = await partly(env, STAGED);
    await pushStaged(env, projectId);
    expect(await lists(env, projectId)).toEqual({
      staged: [],
      pending: [PATH],
    });
  });

  it("is staged by default again once nothing is left out", async () => {
    const env = setup();
    const projectId = await partly(env, STAGED);
    await writeFile(env, projectId, PATH, STAGED);
    await pushStaged(env, projectId);
    await writeFile(env, projectId, PATH, "a later edit");
    expect(await lists(env, projectId)).toEqual({
      staged: [PATH],
      pending: [],
    });
  });

  it("stays unstaged when the whole file was unstaged", async () => {
    const env = setup();
    const projectId = await partly(env, STAGED);
    const choose = (staged: boolean) =>
      env.asOwner.mutation(api.git.setStaged, {
        projectId,
        paths: [PATH],
        staged,
      });
    await choose(false);
    expect(await lists(env, projectId)).toEqual({
      staged: [],
      pending: [PATH],
    });
    await expect(
      env.asStranger.mutation(api.git.setStaged, {
        projectId,
        paths: [PATH],
        staged: true,
      }),
    ).rejects.toThrow();
    await choose(true);
    expect(await lists(env, projectId)).toEqual({
      staged: [PATH],
      pending: [],
    });
  });

  it("is forgotten once a discard or a pull replaces the file", async () => {
    const env = setup();
    const projectId = await partly(env, STAGED);
    await pushStaged(env, projectId);
    await env.t.mutation(api.git.applyRemote, {
      internalKey: KEY,
      projectId,
      entries: [{ path: PATH, sha: await gitBlobSha(STAGED), content: STAGED }],
      force: true,
    });
    expect(await env.asOwner.query(api.git.held, { projectId })).toEqual([]);
  });
});
