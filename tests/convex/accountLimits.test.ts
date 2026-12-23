import { afterEach, describe, expect, it, vi } from "vitest";

import { api, internal } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { getDoc, seedProject } from "./seed";
import { OWNER, setup, STRANGER } from "./setup";

const KEY = "test-internal-key";
const MB = 1024 * 1024;
type Env = ReturnType<typeof setup>;

const limits = (env: Env) => env.asOwner.query(api.storage.mine, {});

const measure = async (env: Env, projectId: Id<"projects">) => {
  vi.useFakeTimers();
  await env.t.mutation(internal.storage.measure, {
    projectId,
    of: "files",
    cursor: null,
    bytes: 0,
  });
  await env.t.finishAllScheduledFunctions(vi.runAllTimers);
  vi.useRealTimers();
};

const upload = async (env: Env, projectId: Id<"projects">, size: number) => {
  const storageId = await env.t.run((ctx) =>
    ctx.storage.store(new Blob(["x".repeat(size)])),
  );
  await env.asOwner.mutation(api.files.createBinaryFile, {
    projectId,
    name: `f${size}.bin`,
    storageId,
  });
  return storageId;
};

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe("the most projects an account can have", () => {
  it("holds for every way to make one, and counts deleted ones", async () => {
    vi.stubEnv("FLINT_MAX_PROJECTS", "2");
    vi.stubEnv("FLINT_CONVEX_INTERNAL_KEY", KEY);
    const env = setup();
    const first = await seedProject(env, { "a.ts": "1" });
    const token = await env.asOwner.mutation(api.sharing.enable, {
      projectId: first,
    });
    const second = await env.asOwner.mutation(api.projects.create, {
      name: "b",
    });
    await env.asOwner.mutation(api.projects.remove, { id: second });
    expect(await limits(env)).toMatchObject({ projects: 2, maxProjects: 2 });

    const full = "You have 2 projects";
    const server = { internalKey: KEY, ownerId: OWNER, name: "c" };
    for (const attempt of [
      () => env.asOwner.mutation(api.projects.create, { name: "c" }),
      () =>
        env.asOwner.mutation(api.projects.createFromTemplate, {
          name: "c",
          templateId: "static",
        }),
      () => env.asOwner.mutation(api.localImport.createProject, { name: "c" }),
      () => env.asOwner.mutation(api.dashboard.duplicate, { id: first }),
      () => env.asOwner.mutation(api.sharing.cloneShared, { token }),
      () => env.t.mutation(api.github.createImportProject, server),
      () =>
        env.t.mutation(api.system.createProjectForServer, {
          ...server,
          conversationTitle: "t",
          prompt: "p",
        }),
    ]) {
      await expect(attempt()).rejects.toThrow(full);
    }
    // Someone else has room of their own.
    await env.asStranger.mutation(api.projects.create, { name: "c" });
    await env.asOwner.mutation(api.trash.deleteProject, { id: second });
    await env.asOwner.mutation(api.projects.create, { name: "c" });
  });
});

describe("the storage an account can use", () => {
  it("counts text and uploads, and refuses what doesn't fit", async () => {
    vi.stubEnv("FLINT_MAX_STORAGE_MB", "1");
    const env = setup();
    const projectId = await seedProject(env, { "a.txt": "x".repeat(400_000) });
    await upload(env, projectId, 500_000);
    expect((await limits(env)).bytes).toBe(900_000);

    await expect(upload(env, projectId, 200_000)).rejects.toThrow(
      "Storage is full",
    );
    await expect(
      env.asOwner.mutation(api.files.createFile, {
        projectId,
        name: "b.txt",
        content: "x".repeat(200_000),
      }),
    ).rejects.toThrow("Storage is full");
    // Small edits always go through: nobody loses what they are typing.
    await env.asOwner.mutation(api.files.createFile, {
      projectId,
      name: "c.txt",
      content: "x",
    });
  });

  it("stops new uploads once it is full", async () => {
    vi.stubEnv("FLINT_MAX_STORAGE_MB", "1");
    const env = setup();
    const projectId = await seedProject(env);
    await upload(env, projectId, MB);
    for (const start of [
      api.files.generateUploadUrl,
      api.conversations.generateAttachmentUploadUrl,
    ]) {
      await expect(env.asOwner.mutation(start, { projectId })).rejects.toThrow(
        "Storage is full",
      );
    }
  });

  it("charges the owner for what an editor adds", async () => {
    vi.stubEnv("FLINT_MAX_STORAGE_MB", "1");
    const env = setup();
    const projectId = await seedProject(env);
    const token = await env.asOwner.mutation(api.members.createInvite, {
      projectId,
      role: "editor",
    });
    await env.asStranger.mutation(api.members.accept, { token });
    await env.asStranger.mutation(api.files.createFile, {
      projectId,
      name: "a.txt",
      content: "x".repeat(50_000),
    });
    expect((await limits(env)).bytes).toBe(50_000);
    expect((await env.asStranger.query(api.storage.mine, {})).bytes).toBe(0);
  });

  it("asks for a copy's whole size before it starts", async () => {
    vi.stubEnv("FLINT_MAX_STORAGE_MB", "1");
    const env = setup();
    const id = await seedProject(env, { "a.txt": "x".repeat(600_000) });
    await expect(
      env.asOwner.mutation(api.dashboard.duplicate, { id }),
    ).rejects.toThrow("Storage is full");
    expect((await limits(env)).projects).toBe(1);
  });

  it("measures the exact size, each upload once", async () => {
    const env = setup();
    const projectId = await seedProject(env, { "a.txt": "12345" });
    await upload(env, projectId, 100);
    // As a duplicated project has it: stored, without an upload row.
    await env.t.run(async (ctx) => {
      const storageId = await ctx.storage.store(new Blob(["y".repeat(30)]));
      await ctx.db.insert("files", {
        projectId,
        name: "copy.bin",
        type: "file",
        storageId,
        updatedAt: 1,
      });
    });
    await measure(env, projectId);
    expect((await limits(env)).bytes).toBe(135);
  });

  it("gives room back once a delete is for good", async () => {
    const env = setup();
    const projectId = await seedProject(env, { "a.txt": "x".repeat(50_000) });
    const [file] = await env.asOwner.query(api.files.getFiles, { projectId });
    vi.useFakeTimers();
    const id = await env.asOwner.mutation(api.files.deleteFile, {
      id: file._id,
    });
    await env.asOwner.mutation(api.trash.deleteFileForever, { id });
    await env.t.finishAllScheduledFunctions(vi.runAllTimers);
    vi.useRealTimers();
    expect((await limits(env)).bytes).toBe(0);
  });

  it("goes with the project", async () => {
    const env = setup();
    const id = await seedProject(env, { "a.txt": "x".repeat(50_000) });
    await env.asOwner.mutation(api.trash.deleteProject, { id });
    expect(await limits(env)).toMatchObject({ projects: 0, bytes: 0 });
  });
});

describe("uploads nobody used", () => {
  it("are removed after a day; files, attachments and new ones stay", async () => {
    vi.useFakeTimers();
    const env = setup();
    const projectId = await seedProject(env);
    const store = () => env.t.run((ctx) => ctx.storage.store(new Blob(["x"])));
    const used = await upload(env, projectId, 10);
    const unused = await store();
    const copied = await store();
    await env.t.run((ctx) =>
      ctx.db.insert("files", {
        projectId,
        name: "copy",
        type: "file",
        storageId: copied,
        updatedAt: 1,
      }),
    );
    vi.setSystemTime(Date.now() + 2 * 24 * 60 * 60_000);
    const fresh = await store();
    await env.t.mutation(internal.storage.removeUnused, {});
    const left = await env.t.run((ctx) =>
      Promise.all(
        [used, copied, fresh, unused].map(
          async (id) => (await ctx.db.system.get(id)) !== null,
        ),
      ),
    );
    expect(left).toEqual([true, true, true, false]);
    expect(await getDoc(env, projectId)).not.toBeNull();
  });
});

describe("rate limits", () => {
  it("count per person and per kind, for the server only", async () => {
    vi.stubEnv("FLINT_CONVEX_INTERNAL_KEY", KEY);
    const { t } = setup();
    const take = (userId: string, name: "secret" | "run" = "secret") =>
      t.mutation(api.rateLimits.take, { internalKey: KEY, userId, name });
    for (let i = 0; i < 10; i++) expect(await take(OWNER)).toBe(0);
    expect(await take(OWNER)).toBeGreaterThan(0);
    expect(await take(OWNER, "run")).toBe(0);
    expect(await take(STRANGER)).toBe(0);
    await expect(
      t.mutation(api.rateLimits.take, {
        internalKey: "wrong",
        userId: OWNER,
        name: "run",
      }),
    ).rejects.toThrow("Invalid internal key");
  });
});
