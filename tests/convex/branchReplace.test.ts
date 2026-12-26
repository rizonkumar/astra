import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { readFile, seedConversation, seedProject, writeFile } from "./seed";
import { setup } from "./setup";

const KEY = "test-internal-key";
type Env = ReturnType<typeof setup>;

beforeEach(() => {
  vi.stubEnv("FLINT_CONVEX_INTERNAL_KEY", KEY);
});
afterEach(() => {
  vi.unstubAllEnvs();
});

const FILES = {
  "docs/a.md": "a",
  "docs/deep/b.md": "b",
  notes: "notes",
  "logo.svg": "<svg/>",
};

const startBranch = async (env: Env) => {
  const projectId = await seedProject(env, FILES);
  const conversationId = await seedConversation(env, projectId, {
    onBranch: true,
  });
  const started = await env.t.mutation(api.system.startExchange, {
    internalKey: KEY,
    conversationId,
    content: "Tidy up",
    mode: "agent",
  });
  const branchId = started.branchId as Id<"branches">;
  const run = { messageId: started.assistantMessageId, runId: started.runId };
  const args = { internalKey: KEY, projectId, branchId, run };
  return {
    projectId,
    branchId,
    remove: async (path: string) => {
      await env.t.mutation(api.system.deleteFiles, { ...args, paths: [path] });
    },
    create: (path: string, content: string) =>
      env.t.mutation(api.system.createFile, { ...args, path, content }),
    createFolder: (path: string) =>
      env.t.mutation(api.system.createFolder, { ...args, path }),
    finish: () =>
      env.t.mutation(api.system.finishMessage, {
        internalKey: KEY,
        ...run,
        status: "completed",
      }),
  };
};

const changesOf = async (env: Env, branchId: Id<"branches">) =>
  Object.fromEntries(
    (await env.asOwner.query(api.branches.changes, { branchId }))!.files.map(
      ({ path, kind, conflict }) => [path, conflict ? `${kind}!` : kind],
    ),
  );

/** The rows of a project's files by name. */
const rowsOf = async (env: Env, projectId: Id<"projects">) => {
  const rows = await env.t.run((ctx) => ctx.db.query("files").collect());
  return new Map(
    rows
      .filter((row) => row.projectId === projectId)
      .map((row) => [row.name, row]),
  );
};

/** Main's file at the root gets a stored file's bytes, as an upload does. */
const makeBinary = (env: Env, projectId: Id<"projects">, name: string) =>
  env.t.run(async (ctx) => {
    const rows = await ctx.db.query("files").collect();
    const file = rows.find(
      (row) => row.projectId === projectId && row.name === name,
    )!;
    const storageId = await ctx.storage.store(new Blob(["png"]));
    await ctx.db.patch(file._id, { content: undefined, storageId });
    return storageId;
  });

describe("a folder a branch replaced with a file", () => {
  const replaced = async (env: Env) => {
    const branch = await startBranch(env);
    await branch.remove("docs");
    await branch.create("docs", "one file now");
    await branch.finish();
    return branch;
  };

  it("merges", async () => {
    const env = setup();
    const { projectId, branchId } = await replaced(env);
    expect(await changesOf(env, branchId)).toMatchObject({ docs: "modified" });
    await env.asOwner.mutation(api.branches.merge, { branchId });
    expect(await readFile(env, projectId, "docs")).toBe("one file now");
    const names = [...(await rowsOf(env, projectId)).keys()].sort();
    expect(names).toEqual(["docs", "logo.svg", "notes"]);
  });

  it("is a conflict once main put something else in the folder", async () => {
    const env = setup();
    const { projectId, branchId } = await replaced(env);
    await writeFile(env, projectId, "docs/deep/new.md", "theirs");
    expect(await changesOf(env, branchId)).toMatchObject({ docs: "modified!" });
    await expect(
      env.asOwner.mutation(api.branches.merge, { branchId }),
    ).rejects.toMatchObject({ data: { code: "conflicts", paths: ["docs"] } });
    expect(await readFile(env, projectId, "docs/deep/new.md")).toBe("theirs");
  });
});

describe("a file a branch replaced with a folder", () => {
  it("merges, and shows that the file goes", async () => {
    const env = setup();
    const { projectId, branchId, ...branch } = await startBranch(env);
    await branch.remove("notes");
    await branch.createFolder("notes");
    await branch.create("notes/today.md", "today");
    await branch.finish();
    expect(await changesOf(env, branchId)).toEqual({
      notes: "deleted",
      "notes/today.md": "added",
    });
    await env.asOwner.mutation(api.branches.merge, { branchId });
    expect(await readFile(env, projectId, "notes/today.md")).toBe("today");
  });

  it("is a conflict once main edited the file", async () => {
    const env = setup();
    const { projectId, branchId, ...branch } = await startBranch(env);
    await branch.remove("notes");
    await branch.createFolder("notes");
    await branch.finish();
    await writeFile(env, projectId, "notes", "newer");
    expect(await changesOf(env, branchId)).toEqual({ notes: "deleted!" });
    await env.asOwner.mutation(api.branches.resolve, {
      branchId,
      path: "notes",
      take: "branch",
    });
    await env.asOwner.mutation(api.branches.merge, { branchId });
    expect((await rowsOf(env, projectId)).get("notes")?.type).toBe("folder");
  });

  it("isn't undone while the branch has files in the folder", async () => {
    const env = setup();
    const { branchId, ...branch } = await startBranch(env);
    await branch.remove("notes");
    await branch.create("notes/today.md", "today");
    await branch.finish();
    await expect(
      env.asOwner.mutation(api.branches.undoFile, { branchId, path: "notes" }),
    ).rejects.toThrow("folder");
  });
});

describe("a file that became an image on main", () => {
  const conflicted = async (env: Env) => {
    const { projectId, branchId, ...branch } = await startBranch(env);
    await branch.remove("logo.svg");
    await branch.create("logo.svg", "<svg>new</svg>");
    await branch.finish();
    const storageId = await makeBinary(env, projectId, "logo.svg");
    expect(await changesOf(env, branchId)).toEqual({
      "logo.svg": "modified!",
    });
    return { projectId, branchId, storageId };
  };

  it("can be settled with the branch's text, and the image waits in the trash", async () => {
    const env = setup();
    const { projectId, branchId, storageId } = await conflicted(env);
    await env.asOwner.mutation(api.branches.resolve, {
      branchId,
      path: "logo.svg",
      take: "branch",
    });
    expect(await changesOf(env, branchId)).toEqual({ "logo.svg": "modified" });
    await env.asOwner.mutation(api.branches.merge, { branchId });
    const file = (await rowsOf(env, projectId)).get("logo.svg");
    expect(file).toMatchObject({ content: "<svg>new</svg>" });
    expect(file?.storageId).toBeUndefined();
    const trashed = await env.t.run((ctx) =>
      ctx.db.query("trashedFiles").collect(),
    );
    expect(trashed.map((row) => row.storageId)).toContain(storageId);
  });

  it("stays the image when main's version is taken", async () => {
    const env = setup();
    const { projectId, branchId, storageId } = await conflicted(env);
    await env.asOwner.mutation(api.branches.resolve, {
      branchId,
      path: "logo.svg",
      take: "main",
    });
    await env.asOwner.mutation(api.branches.merge, { branchId });
    const file = (await rowsOf(env, projectId)).get("logo.svg");
    expect(file?.storageId).toBe(storageId);
  });
});
