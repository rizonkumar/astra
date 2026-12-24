import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { readFile, seedProject } from "./seed";
import { setup, STRANGER } from "./setup";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const seed = async () => {
  const env = setup();
  const projectId = await seedProject(env, {
    "a.ts": "a",
    "b.ts": "b",
    "src/a.ts": "other a",
    "src/lib/deep.ts": "deep",
    "docs/readme.md": "readme",
  });
  const rows = await env.t.run((ctx) => ctx.db.query("files").collect());
  const byId = new Map(rows.map((row) => [row._id, row]));
  const ids = new Map<string, Id<"files">>();
  for (const row of rows) {
    let path = row.name;
    for (let up = row.parentId; up; up = byId.get(up)!.parentId) {
      path = `${byId.get(up)!.name}/${path}`;
    }
    ids.set(path, row._id);
  }
  const id = (path: string) => ids.get(path)!;
  const paths = async () => {
    const all = await env.t.run((ctx) => ctx.db.query("files").collect());
    return all.filter((row) => row.type === "file").length;
  };
  return { env, projectId, id, count: paths };
};

type Env = ReturnType<typeof setup>;

const addViewer = ({ t }: Env, projectId: Id<"projects">) =>
  t.run((ctx) =>
    ctx.db.insert("projectMembers", {
      projectId,
      userId: STRANGER,
      name: "Guest",
      role: "viewer",
    }),
  );

const addFolder = (
  { t }: Env,
  projectId: Id<"projects">,
  name: string,
  files: number,
  content = "x",
) =>
  t.run(async (ctx) => {
    const updatedAt = Date.now();
    const parentId = await ctx.db.insert("files", {
      projectId,
      name,
      type: "folder",
      updatedAt,
    });
    for (let index = 0; index < files; index++) {
      await ctx.db.insert("files", {
        projectId,
        parentId,
        name: `${index}.txt`,
        type: "file",
        content,
        updatedAt,
      });
    }
    return parentId;
  });

describe("moveFiles", () => {
  it("moves several at once and leaves what is there already", async () => {
    const { env, projectId, id } = await seed();
    await env.asOwner.mutation(api.files.moveFiles, {
      projectId,
      ids: [id("b.ts"), id("src"), id("docs/readme.md")],
      parentId: id("docs"),
    });
    expect(await readFile(env, projectId, "docs/b.ts")).toBe("b");
    expect(await readFile(env, projectId, "docs/src/lib/deep.ts")).toBe("deep");
    expect(await readFile(env, projectId, "docs/readme.md")).toBe("readme");
  });

  it("keeps a file in its folder when both are selected", async () => {
    const { env, projectId, id } = await seed();
    await env.asOwner.mutation(api.files.moveFiles, {
      projectId,
      ids: [id("src/lib/deep.ts"), id("src")],
      parentId: id("docs"),
    });
    expect(await readFile(env, projectId, "docs/src/lib/deep.ts")).toBe("deep");
    expect(await readFile(env, projectId, "docs/deep.ts")).toBeNull();
  });

  it("moves nothing when a name is taken, and names it", async () => {
    const { env, projectId, id } = await seed();
    await expect(
      env.asOwner.mutation(api.files.moveFiles, {
        projectId,
        ids: [id("b.ts"), id("a.ts")],
        parentId: id("src"),
      }),
    ).rejects.toThrow(/\\?"a\.ts\\?" already exists there\. Nothing was moved/);
    expect(await readFile(env, projectId, "b.ts")).toBe("b");
  });

  it("moves nothing when two of them have the same name", async () => {
    const { env, projectId, id } = await seed();
    await expect(
      env.asOwner.mutation(api.files.moveFiles, {
        projectId,
        ids: [id("src/a.ts"), id("a.ts")],
        parentId: id("docs"),
      }),
    ).rejects.toThrow(/More than one of these is named/);
    expect(await readFile(env, projectId, "src/a.ts")).toBe("other a");
  });

  it("refuses a folder into itself, and too much at once", async () => {
    const { env, projectId, id } = await seed();
    await expect(
      env.asOwner.mutation(api.files.moveFiles, {
        projectId,
        ids: [id("b.ts"), id("src")],
        parentId: id("src/lib"),
      }),
    ).rejects.toThrow(/into itself/);

    const folder = await addFolder(
      env,
      projectId,
      "big",
      8,
      "x".repeat(900_000),
    );
    const big = await env.t.run((ctx) =>
      ctx.db
        .query("files")
        .withIndex("by_project_parent", (q) =>
          q.eq("projectId", projectId).eq("parentId", folder),
        )
        .collect(),
    );
    await expect(
      env.asOwner.mutation(api.files.moveFiles, {
        projectId,
        ids: big.map((file) => file._id),
      }),
    ).rejects.toThrow(/too big to move together/);
  });
});

describe("deleteFiles", () => {
  it("deletes a folder and its child once, and restores all of them", async () => {
    const { env, projectId, id, count } = await seed();
    const { trashIds, rest } = await env.asOwner.mutation(
      api.files.deleteFiles,
      { projectId, ids: [id("src/lib/deep.ts"), id("src"), id("b.ts")] },
    );
    expect(rest).toEqual([]);
    expect(trashIds).toHaveLength(2);
    expect(await count()).toBe(2);
    const { files } = await env.asOwner.query(api.trash.list, {});
    expect(files.map((file) => file.path).sort()).toEqual(["b.ts", "src"]);

    // One was already put back from Recently deleted.
    await env.asOwner.mutation(api.trash.restoreFile, { id: trashIds[1] });
    expect(
      await env.asOwner.mutation(api.trash.restoreFiles, { ids: trashIds }),
    ).toEqual({ restored: 1, rest: [] });
    expect(await readFile(env, projectId, "src/lib/deep.ts")).toBe("deep");
    expect(await count()).toBe(5);
  });

  it("does big folders in several goes, each of them whole", async () => {
    const { env, projectId, count } = await seed();
    const folders = [
      await addFolder(env, projectId, "one", 600),
      await addFolder(env, projectId, "two", 600),
    ];
    const first = await env.asOwner.mutation(api.files.deleteFiles, {
      projectId,
      ids: folders,
    });
    expect(first.trashIds).toHaveLength(1);
    expect(first.rest).toEqual([folders[1]]);
    expect(await count()).toBe(605);

    const second = await env.asOwner.mutation(api.files.deleteFiles, {
      projectId,
      ids: first.rest,
    });
    expect(second.rest).toEqual([]);

    const ids = [...first.trashIds, ...second.trashIds];
    const undo = await env.asOwner.mutation(api.trash.restoreFiles, { ids });
    expect(undo).toEqual({ restored: 1, rest: [ids[1]] });
    await env.asOwner.mutation(api.trash.restoreFiles, { ids: undo.rest });
    expect(await count()).toBe(1205);
  });

  it("deletes one folder that is over the budget by itself", async () => {
    const { env, projectId, count } = await seed();
    const folder = await addFolder(env, projectId, "huge", 1100);
    const { trashIds, rest } = await env.asOwner.mutation(
      api.files.deleteFiles,
      { projectId, ids: [folder] },
    );
    expect(trashIds).toHaveLength(1);
    expect(rest).toEqual([]);
    expect(await count()).toBe(5);
  });
});

describe("who may act on several files", () => {
  it("lets editors, not viewers or strangers", async () => {
    const { env, projectId, id, count } = await seed();
    const move = () =>
      env.asStranger.mutation(api.files.moveFiles, {
        projectId,
        ids: [id("b.ts")],
        parentId: id("docs"),
      });
    const remove = () =>
      env.asStranger.mutation(api.files.deleteFiles, {
        projectId,
        ids: [id("b.ts")],
      });
    await expect(move()).rejects.toThrow();
    await expect(remove()).rejects.toThrow();

    await addViewer(env, projectId);
    await expect(move()).rejects.toThrow(/not change it/);
    await expect(remove()).rejects.toThrow(/not change it/);
    expect(await count()).toBe(5);

    const { trashIds } = await env.asOwner.mutation(api.files.deleteFiles, {
      projectId,
      ids: [id("a.ts")],
    });
    await expect(
      env.asStranger.mutation(api.trash.restoreFiles, { ids: trashIds }),
    ).rejects.toThrow();

    await env.t.run(async (ctx) => {
      const [member] = await ctx.db.query("projectMembers").collect();
      await ctx.db.patch(member._id, { role: "editor" });
    });
    await move();
    expect(await readFile(env, projectId, "docs/b.ts")).toBe("b");
  });

  it("rejects files of another project and changes nothing", async () => {
    const { env, projectId, id } = await seed();
    const other = await seedProject(env, { "theirs.ts": "theirs" });
    const theirs = await env.t.run(async (ctx) => {
      const rows = await ctx.db.query("files").collect();
      return rows.find((row) => row.name === "theirs.ts")!._id;
    });
    await expect(
      env.asOwner.mutation(api.files.deleteFiles, {
        projectId,
        ids: [id("b.ts"), theirs],
      }),
    ).rejects.toThrow(/not found/);
    await expect(
      env.asOwner.mutation(api.files.moveFiles, {
        projectId,
        ids: [theirs],
        parentId: id("docs"),
      }),
    ).rejects.toThrow(/Nothing was moved/);
    expect(await readFile(env, projectId, "b.ts")).toBe("b");
    expect(await readFile(env, other, "theirs.ts")).toBe("theirs");
  });
});
