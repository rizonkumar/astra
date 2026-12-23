import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api, internal } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { TRASH_DAYS } from "../../convex/lib/trashLimits";
import { readFile, seedProject } from "./seed";
import { setup } from "./setup";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

type Env = ReturnType<typeof setup>;

const settle = (env: Env) => env.t.finishAllScheduledFunctions(vi.runAllTimers);

const seed = async () => {
  const env = setup();
  const projectId = await seedProject(env, {
    "docs/a.md": "one",
    "docs/deep/b.md": "two",
    "keep.txt": "keep",
  });
  const find = async (path: string) =>
    (await env.asOwner.query(api.checkpoints.findFile, { projectId, path }))!;
  const docs = await env.t.run(async (ctx) => {
    const rows = await ctx.db.query("files").collect();
    return rows.find((row) => row.name === "docs")!._id;
  });
  return { env, projectId, docs, find };
};

const listFiles = async (env: Env, projectId: Id<"projects">) =>
  (await env.asOwner.query(api.files.getFiles, { projectId }))
    .map((file) => file.name)
    .sort();

const trashed = async (env: Env) =>
  (await env.asOwner.query(api.trash.list, {})).files;

const counts = (env: Env) =>
  env.t.run(async (ctx) => ({
    entries: (await ctx.db.query("fileTrash").collect()).length,
    rows: (await ctx.db.query("trashedFiles").collect()).length,
    versions: (await ctx.db.query("fileVersions").collect()).length,
  }));

describe("deleting files", () => {
  it("hides a folder everywhere and restores it with its history", async () => {
    const { env, projectId, docs, find } = await seed();
    const a = await find("docs/a.md");
    await env.asOwner.mutation(api.files.updateFile, {
      id: a,
      content: "one, edited",
    });

    const id = await env.asOwner.mutation(api.files.deleteFile, { id: docs });
    expect(await listFiles(env, projectId)).toEqual(["keep.txt"]);
    expect(await env.asOwner.query(api.files.getFile, { id: a })).toBeNull();
    expect(await trashed(env)).toMatchObject([
      { _id: id, name: "docs", path: "docs", type: "folder" },
    ]);
    await expect(
      env.asStranger.mutation(api.trash.restoreFile, { id }),
    ).rejects.toThrow();

    await env.asOwner.mutation(api.trash.restoreFile, { id });
    await settle(env);
    expect(await readFile(env, projectId, "docs/deep/b.md")).toBe("two");
    const history = await env.asOwner.query(api.history.listVersions, {
      fileId: await find("docs/a.md"),
      paginationOpts: { numItems: 10, cursor: null },
    });
    expect(history.page).toHaveLength(2);
    expect(await trashed(env)).toEqual([]);
  });

  it("renames on a taken name and remakes missing folders", async () => {
    const { env, projectId, docs, find } = await seed();
    const b = await env.asOwner.mutation(api.files.deleteFile, {
      id: await find("docs/deep/b.md"),
    });
    await env.asOwner.mutation(api.files.deleteFile, { id: docs });
    expect(
      await env.asOwner.mutation(api.trash.restoreFile, { id: b }),
    ).toEqual({ name: "b.md" });
    expect(await readFile(env, projectId, "docs/deep/b.md")).toBe("two");

    const again = await env.asOwner.mutation(api.files.deleteFile, {
      id: await find("keep.txt"),
    });
    await env.asOwner.mutation(api.files.createFile, {
      projectId,
      name: "keep.txt",
      content: "new",
    });
    expect(
      await env.asOwner.mutation(api.trash.restoreFile, { id: again }),
    ).toEqual({ name: "keep (restored).txt" });
    expect(await readFile(env, projectId, "keep.txt")).toBe("new");
    expect(await readFile(env, projectId, "keep (restored).txt")).toBe("keep");
  });

  it("counts toward storage until it is gone for good", async () => {
    const { env, projectId, docs } = await seed();
    const bytes = () =>
      env.t.run(async (ctx) => {
        const rows = await ctx.db.query("projectSizes").collect();
        return rows[0]?.bytes;
      });
    const measure = async () => {
      await env.t.mutation(internal.storage.measure, {
        projectId,
        of: "files",
        cursor: null,
        bytes: 0,
      });
      await settle(env);
      return bytes();
    };
    const before = await measure();
    const id = await env.asOwner.mutation(api.files.deleteFile, { id: docs });
    expect(await measure()).toBe(before);
    await env.asOwner.mutation(api.trash.deleteFileForever, { id });
    await settle(env);
    expect(await measure()).toBe("keep".length);
    expect(await counts(env)).toEqual({ entries: 0, rows: 0, versions: 0 });
  });

  it("purges after 30 days, and with the project", async () => {
    const { env, projectId, docs, find } = await seed();
    await env.asOwner.mutation(api.files.deleteFile, { id: docs });
    await env.t.mutation(internal.trash.purge, {});
    expect((await counts(env)).entries).toBe(1);
    vi.advanceTimersByTime((TRASH_DAYS + 1) * 24 * 60 * 60_000);
    await env.t.mutation(internal.trash.purge, {});
    await settle(env);
    expect(await counts(env)).toMatchObject({ entries: 0, rows: 0 });

    await env.asOwner.mutation(api.files.deleteFile, {
      id: await find("keep.txt"),
    });
    await env.asOwner.mutation(api.trash.deleteProject, { id: projectId });
    await settle(env);
    expect(await counts(env)).toEqual({ entries: 0, rows: 0, versions: 0 });
  });

  it("empties deleted files with everything else", async () => {
    const { env, docs } = await seed();
    await env.asOwner.mutation(api.files.deleteFile, { id: docs });
    await env.asOwner.mutation(api.trash.empty, {});
    await settle(env);
    expect(await counts(env)).toMatchObject({ entries: 0, rows: 0 });
  });
});

describe("a deletion with something taken back out of it", () => {
  it("keeps what is left in its own folder", async () => {
    const { env, projectId, docs } = await seed();
    const id = await env.asOwner.mutation(api.files.deleteFile, { id: docs });
    // What a revert does when it remakes the folder for one of its files.
    await env.t.run(async (ctx) => {
      const rows = await ctx.db.query("trashedFiles").collect();
      await ctx.db.delete(rows.find((row) => row.path === "docs")!._id);
    });
    await env.asOwner.mutation(api.trash.restoreFile, { id });
    await settle(env);
    expect(await readFile(env, projectId, "docs/a.md")).toBe("one");
    expect(await readFile(env, projectId, "docs/deep/b.md")).toBe("two");
  });

  it("keeps a blob another file still shows", async () => {
    const { env, projectId } = await seed();
    const storageId = await env.t.run(async (ctx) => {
      const blob = await ctx.storage.store(new Blob(["png"]));
      for (const name of ["a.png", "b.png"]) {
        await ctx.db.insert("files", {
          projectId,
          name,
          type: "file",
          storageId: blob,
          updatedAt: Date.now(),
        });
      }
      return blob;
    });
    const a = (await env.asOwner.query(api.checkpoints.findFile, {
      projectId,
      path: "a.png",
    }))!;
    const id = await env.asOwner.mutation(api.files.deleteFile, { id: a });
    await env.asOwner.mutation(api.trash.deleteFileForever, { id });
    await settle(env);
    expect(
      await env.t.run((ctx) => ctx.db.system.get(storageId)),
    ).not.toBeNull();
  });
});
