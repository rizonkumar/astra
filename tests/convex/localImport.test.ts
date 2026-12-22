import { describe, expect, it } from "vitest";

import { textKey } from "../../src/features/folder-sync/lib/hash";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { getDoc, readFile } from "./seed";
import { OWNER, setup } from "./setup";

type Env = ReturnType<typeof setup>;

const create = (env: Env, name = "My app", template?: string) =>
  env.asOwner.mutation(api.localImport.createProject, { name, template });

const write = (
  env: Env,
  projectId: Id<"projects">,
  entries: { path: string; content?: string; storageId?: Id<"_storage"> }[],
) => env.asOwner.mutation(api.localImport.writeBatch, { projectId, entries });

const tree = (env: Env, projectId: Id<"projects">) =>
  env.t.run(async (ctx) => {
    const files = await ctx.db
      .query("files")
      .withIndex("by_project", (q) => q.eq("projectId", projectId))
      .collect();
    const byId = new Map(files.map((f) => [f._id, f]));
    const pathOf = (id: Id<"files">): string => {
      const file = byId.get(id)!;
      return file.parentId
        ? `${pathOf(file.parentId)}/${file.name}`
        : file.name;
    };
    return files
      .map((f) => `${pathOf(f._id)}${f.type === "folder" ? "/" : ""}`)
      .sort();
  });

describe("localImport.createProject", () => {
  it("creates an importing project owned by the caller", async () => {
    const env = setup();
    const id = await create(env, "  My app  ", "nextjs");
    expect(await getDoc(env, id)).toMatchObject({
      name: "My app",
      ownerId: OWNER,
      importStatus: "importing",
      template: "nextjs",
    });
  });

  it("drops unknown templates and caps the name", async () => {
    const env = setup();
    const id = await create(env, "x".repeat(150), "cobol");
    const project = await getDoc(env, id);
    expect(project?.template).toBeUndefined();
    expect(project?.name).toHaveLength(100);
  });

  it("rejects empty names and signed-out callers", async () => {
    const env = setup();
    await expect(create(env, "   ")).rejects.toThrow("cannot be empty");
    await expect(
      env.t.mutation(api.localImport.createProject, { name: "x" }),
    ).rejects.toThrow("Unauthorized");
  });
});

describe("localImport.writeBatch", () => {
  it("writes files and creates their folders once", async () => {
    const env = setup();
    const projectId = await create(env);
    await write(env, projectId, [
      { path: "package.json", content: "{}" },
      { path: "src/app/page.tsx", content: "page" },
      { path: "./src/app/layout.tsx", content: "layout" },
    ]);
    await write(env, projectId, [{ path: "src/lib/a.ts", content: "a" }]);
    expect(await tree(env, projectId)).toEqual([
      "package.json",
      "src/",
      "src/app/",
      "src/app/layout.tsx",
      "src/app/page.tsx",
      "src/lib/",
      "src/lib/a.ts",
    ]);
  });

  it("overwrites a file sent again in a later batch", async () => {
    const env = setup();
    const projectId = await create(env);
    await write(env, projectId, [{ path: "a.txt", content: "one" }]);
    await write(env, projectId, [{ path: "a.txt", content: "two" }]);
    expect(await readFile(env, projectId, "a.txt")).toBe("two");
    expect(await tree(env, projectId)).toEqual(["a.txt"]);
  });

  it("keeps binaries as storage ids", async () => {
    const env = setup();
    const projectId = await create(env);
    const storageId = await env.t.run((ctx) =>
      ctx.storage.store(new Blob([new Uint8Array([1, 2, 3])])),
    );
    await write(env, projectId, [{ path: "img/logo.png", storageId }]);
    const file = await env.t.run((ctx) =>
      ctx.db
        .query("files")
        .withIndex("by_project", (q) => q.eq("projectId", projectId))
        .filter((q) => q.eq(q.field("name"), "logo.png"))
        .unique(),
    );
    expect(file?.storageId).toBe(storageId);
    expect(file?.content).toBeUndefined();
  });

  it("accepts 50 files in a batch and refuses 51", async () => {
    const env = setup();
    const projectId = await create(env);
    const batch = (n: number) =>
      Array.from({ length: n }, (_, i) => ({ path: `f${i}.txt`, content: "" }));
    await write(env, projectId, batch(50));
    expect(await tree(env, projectId)).toHaveLength(50);
    await expect(write(env, projectId, batch(51))).rejects.toThrow(
      "Too many files in one batch",
    );
  });

  it("needs exactly one of content or storage id", async () => {
    const env = setup();
    const projectId = await create(env);
    const storageId = await env.t.run((ctx) =>
      ctx.storage.store(new Blob(["x"])),
    );
    await expect(write(env, projectId, [{ path: "a" }])).rejects.toThrow(
      "Each file needs content or a storage id",
    );
    await expect(
      write(env, projectId, [{ path: "a", content: "x", storageId }]),
    ).rejects.toThrow("Each file needs content or a storage id");
  });

  it("refuses text too large to keep inline", async () => {
    const env = setup();
    const projectId = await create(env);
    await expect(
      write(env, projectId, [
        { path: "big.txt", content: "x".repeat(800_001) },
      ]),
    ).rejects.toThrow("big.txt is too large to keep as text");
  });

  it("refuses traversal and writing over a folder", async () => {
    const env = setup();
    const projectId = await create(env);
    await expect(
      write(env, projectId, [{ path: "../etc/passwd", content: "x" }]),
    ).rejects.toThrow('".." is not allowed');
    await write(env, projectId, [{ path: "src/a.ts", content: "" }]);
    await expect(
      write(env, projectId, [{ path: "src", content: "x" }]),
    ).rejects.toThrow("src is already a folder");
  });

  it("is all-or-nothing per batch", async () => {
    const env = setup();
    const projectId = await create(env);
    await expect(
      write(env, projectId, [
        { path: "ok.txt", content: "fine" },
        { path: "bad", content: undefined },
      ]),
    ).rejects.toThrow();
    expect(await tree(env, projectId)).toEqual([]);
  });

  it("only writes to the caller's project while it imports", async () => {
    const env = setup();
    const projectId = await create(env);
    await expect(
      env.asStranger.mutation(api.localImport.writeBatch, {
        projectId,
        entries: [{ path: "a", content: "x" }],
      }),
    ).rejects.toThrow("Unauthorized");

    await env.asOwner.mutation(api.localImport.finish, { projectId });
    await expect(
      write(env, projectId, [{ path: "a", content: "x" }]),
    ).rejects.toThrow("This project is not importing");
  });
});

describe("localImport.finish", () => {
  it("clears the status after a clean import", async () => {
    const env = setup();
    const projectId = await create(env);
    await env.asOwner.mutation(api.localImport.finish, { projectId });
    const project = await getDoc(env, projectId);
    expect(project?.importStatus).toBeUndefined();
    expect(project?.importError).toBeUndefined();
  });

  it("keeps a partial-import note", async () => {
    const env = setup();
    const projectId = await create(env);
    await env.asOwner.mutation(api.localImport.finish, {
      projectId,
      skipped: "Skipped files: 2 too large to import.",
    });
    expect(await getDoc(env, projectId)).toMatchObject({
      importStatus: "completed",
      importError: "Skipped files: 2 too large to import.",
    });
  });
});

describe("localImport.dismissNote", () => {
  it("clears a partial-import note for the owner only", async () => {
    const env = setup();
    const projectId = await create(env);
    await env.asOwner.mutation(api.localImport.finish, {
      projectId,
      skipped: "Skipped files: 2 too large to import.",
    });
    await expect(
      env.asStranger.mutation(api.localImport.dismissNote, { projectId }),
    ).rejects.toThrow("Unauthorized");
    await env.asOwner.mutation(api.localImport.dismissNote, { projectId });
    const project = await getDoc(env, projectId);
    expect(project?.importStatus).toBeUndefined();
    expect(project?.importError).toBeUndefined();
  });

  it("leaves an import that is still running alone", async () => {
    const env = setup();
    const projectId = await create(env);
    await env.asOwner.mutation(api.localImport.dismissNote, { projectId });
    expect((await getDoc(env, projectId))?.importStatus).toBe("importing");
  });
});

describe("localImport.syncFromDisk", () => {
  it("leaves a file alone that isn't as the client saw it", async () => {
    const env = setup();
    const projectId = await create(env);
    await write(env, projectId, [
      { path: "a.ts", content: "1" },
      { path: "b.ts", content: "1" },
      { path: "c.ts", content: "1" },
    ]);
    const result = await env.asOwner.mutation(api.localImport.syncFromDisk, {
      projectId,
      entries: [
        { path: "a.ts", content: "disk" },
        { path: "b.ts", content: "disk" },
        { path: "new.ts", content: "disk" },
      ],
      deletes: ["c.ts"],
      expected: [
        { path: "a.ts", key: textKey("1") },
        { path: "b.ts", key: textKey("0") },
        { path: "c.ts", key: textKey("0") },
        { path: "new.ts", key: null },
      ],
    });
    expect(result).toEqual({ skipped: ["b.ts", "c.ts"] });
    expect(await tree(env, projectId)).toEqual([
      "a.ts",
      "b.ts",
      "c.ts",
      "new.ts",
    ]);
    expect(await readFile(env, projectId, "a.ts")).toBe("disk");
    expect(await readFile(env, projectId, "b.ts")).toBe("1");
  });
});
