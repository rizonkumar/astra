import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api, internal } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import {
  MAX_PICTURE_BYTES,
  PICTURE_GAP_MS,
} from "../../convex/lib/pictureLimits";
import { seedProject } from "./seed";
import { OWNER, setup } from "./setup";

type Env = ReturnType<typeof setup>;
const KEY = "test-internal-key";

/** Bytes that start like a JPEG; `fill` makes one differ from another. */
const jpeg = (size = 1_000, fill = 1) => {
  const bytes = new Uint8Array(size).fill(fill);
  bytes.set([0xff, 0xd8, 0xff, 0xe0]);
  return bytes.buffer;
};

const save = (who: Env["asOwner"], projectId: Id<"projects">, image = jpeg()) =>
  who.action(api.projectPictures.save, { projectId, image });
const get = (who: Env["asOwner"], id: string) =>
  who.query(api.projectPictures.get, { id });
const join = async (
  env: Env,
  projectId: Id<"projects">,
  role: "editor" | "viewer",
) => {
  const token = await env.asOwner.mutation(api.members.createInvite, {
    projectId,
    role,
  });
  await env.asStranger.mutation(api.members.accept, { token });
};
// A second more: each mutation of the test backend moves the time a little.
const later = () => vi.setSystemTime(Date.now() + PICTURE_GAP_MS + 1_000);
const blobs = (env: Env) =>
  env.t.run((ctx) => ctx.db.system.query("_storage").collect());
const bytesUsed = async (env: Env) =>
  (await env.asOwner.query(api.storage.mine, {})).bytes;

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubEnv("FLINT_CONVEX_INTERNAL_KEY", KEY);
});
afterEach(() => vi.useRealTimers());

describe("saving a project's picture", () => {
  it("keeps one, and a new one takes the place of the old", async () => {
    const env = setup();
    const projectId = await seedProject(env);
    expect(await get(env.asOwner, projectId)).toMatchObject({
      url: null,
      off: false,
    });
    expect(await save(env.asOwner, projectId)).toBe(true);
    const first = await get(env.asOwner, projectId);
    expect(first?.url).toBeTruthy();
    expect(await bytesUsed(env)).toBe(1_000);

    later();
    expect(await save(env.asOwner, projectId, jpeg(2_000, 2))).toBe(true);
    const second = await get(env.asOwner, projectId);
    expect(second?.hash).not.toBe(first?.hash);
    expect(await blobs(env)).toHaveLength(1);
    expect(await bytesUsed(env)).toBe(2_000);
  });

  it("takes one every few minutes at most, and leaves no file behind", async () => {
    const env = setup();
    const projectId = await seedProject(env);
    await save(env.asOwner, projectId);
    expect(await save(env.asOwner, projectId, jpeg(1_000, 2))).toBe(false);
    expect(await blobs(env)).toHaveLength(1);
  });

  it("checks the size and what the bytes really are", async () => {
    const env = setup();
    const projectId = await seedProject(env);
    await expect(
      save(env.asOwner, projectId, jpeg(MAX_PICTURE_BYTES + 1)),
    ).rejects.toThrow("too large");
    const html = new TextEncoder().encode("<script></script>").buffer;
    await expect(save(env.asOwner, projectId, html)).rejects.toThrow("JPEG");
    expect(await blobs(env)).toHaveLength(0);
  });

  it("needs room in the owner's storage", async () => {
    vi.stubEnv("FLINT_MAX_STORAGE_MB", "1");
    const env = setup();
    const half = "x".repeat(512 * 1024 - 200);
    const projectId = await seedProject(env, { "a.txt": half, "b.txt": half });
    await expect(save(env.asOwner, projectId)).rejects.toThrow(
      "Storage is full",
    );
    expect(await blobs(env)).toHaveLength(0);
  });

  it("isn't taken for an upload nobody used", async () => {
    const env = setup();
    const projectId = await seedProject(env);
    await save(env.asOwner, projectId);
    vi.setSystemTime(Date.now() + 2 * 24 * 60 * 60_000);
    await env.t.mutation(internal.storage.removeUnused, {});
    expect(await blobs(env)).toHaveLength(1);
  });
});

describe("who may see and change it", () => {
  it("is for people in the project only", async () => {
    const env = setup();
    const projectId = await seedProject(env);
    await save(env.asOwner, projectId);
    expect(await get(env.asStranger, projectId)).toBeNull();
    expect(await env.t.query(api.projectPictures.get, { id: projectId })).toBe(
      null,
    );
    expect(await get(env.asOwner, "not-an-id")).toBeNull();
    later();
    await expect(save(env.asStranger, projectId)).rejects.toThrow();
    await expect(
      env.asStranger.mutation(api.projectPictures.remove, { projectId }),
    ).rejects.toThrow();
  });

  it("lets viewers look, and nothing else", async () => {
    const env = setup();
    const projectId = await seedProject(env);
    await save(env.asOwner, projectId);
    await join(env, projectId, "viewer");
    expect((await get(env.asStranger, projectId))?.url).toBeTruthy();
    later();
    await expect(save(env.asStranger, projectId)).rejects.toThrow("view");
    await expect(
      env.asStranger.mutation(api.projectPictures.remove, { projectId }),
    ).rejects.toThrow("view");
  });

  it("lets editors save and remove, but only the owner turn them off", async () => {
    const env = setup();
    const projectId = await seedProject(env);
    await join(env, projectId, "editor");
    expect(await save(env.asStranger, projectId)).toBe(true);
    await env.asStranger.mutation(api.projectPictures.remove, { projectId });
    await expect(
      env.asStranger.mutation(api.projectPictures.setOff, {
        projectId,
        off: true,
      }),
    ).rejects.toThrow("owner");
  });
});

describe("removing it and turning pictures off", () => {
  it("removes the file but remembers what it looked like", async () => {
    const env = setup();
    const projectId = await seedProject(env);
    await save(env.asOwner, projectId);
    const { hash } = (await get(env.asOwner, projectId))!;
    await env.asOwner.mutation(api.projectPictures.remove, { projectId });
    expect(await get(env.asOwner, projectId)).toMatchObject({
      url: null,
      hash,
    });
    expect(await blobs(env)).toHaveLength(0);
    expect(await bytesUsed(env)).toBe(0);
  });

  it("takes none while they are off, and one soon after", async () => {
    const env = setup();
    const projectId = await seedProject(env);
    await save(env.asOwner, projectId);
    const turn = (off: boolean) =>
      env.asOwner.mutation(api.projectPictures.setOff, { projectId, off });
    await turn(true);
    expect(await blobs(env)).toHaveLength(0);
    later();
    expect(await save(env.asOwner, projectId)).toBe(false);
    expect(await blobs(env)).toHaveLength(0);
    await turn(false);
    expect(await save(env.asOwner, projectId)).toBe(true);
  });
});

describe("where it doesn't go, and when it goes", () => {
  it("isn't in the public page, a copy or a clone", async () => {
    const env = setup();
    const projectId = await seedProject(env, { "a.txt": "a" });
    await save(env.asOwner, projectId);
    const { url, hash } = (await get(env.asOwner, projectId))!;
    const token = await env.asOwner.mutation(api.sharing.enable, { projectId });
    const shared = JSON.stringify(
      await env.t.query(api.sharing.getShared, { token }),
    );
    expect(shared).not.toContain(url!);
    expect(shared).not.toContain(hash!);

    const copyId = await env.asOwner.mutation(api.dashboard.duplicate, {
      id: projectId,
    });
    await env.asStranger.mutation(api.sharing.cloneShared, { token });
    await env.t.finishAllScheduledFunctions(vi.runAllTimers);
    expect((await get(env.asOwner, copyId))?.url).toBeNull();
    expect(
      await env.t.run((ctx) => ctx.db.query("projectPictures").collect()),
    ).toHaveLength(1);
    expect(await blobs(env)).toHaveLength(1);
  });

  const gone = async (env: Env) => {
    await env.t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(await blobs(env)).toHaveLength(0);
    expect(
      await env.t.run((ctx) => ctx.db.query("projectPictures").collect()),
    ).toHaveLength(0);
  };

  it("goes with the project, and can't be seen from the trash", async () => {
    const env = setup();
    const id = await seedProject(env);
    await save(env.asOwner, id);
    await env.asOwner.mutation(api.projects.remove, { id });
    expect(await get(env.asOwner, id)).toBeNull();
    await env.asOwner.mutation(api.trash.deleteProject, { id });
    await gone(env);
  });

  it("goes with the owner's account, whoever saved it", async () => {
    const env = setup();
    const projectId = await seedProject(env);
    await join(env, projectId, "editor");
    await save(env.asStranger, projectId);
    await env.t.mutation(api.account.eraseForServer, {
      internalKey: KEY,
      userId: OWNER,
    });
    await gone(env);
  });
});
