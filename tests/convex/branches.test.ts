import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api, internal } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { getDoc, readFile, seedConversation, seedProject, writeFile } from "./seed";
import { setup } from "./setup";

const KEY = "test-internal-key";

beforeEach(() => {
  vi.stubEnv("FLINT_CONVEX_INTERNAL_KEY", KEY);
});
afterEach(() => {
  vi.unstubAllEnvs();
});

type Env = ReturnType<typeof setup>;

const FILES = {
  "src/app.ts": "const a = 1;\nconst b = 2;\nconst c = 3;\n",
  "src/util.ts": "export const util = true;\n",
  "README.md": "# Hello\n",
};

/** A project and a branch thread whose first message started a run. */
const branchThread = async (env: Env, text = "Add a dark mode toggle") => {
  const projectId = await seedProject(env, FILES);
  const conversationId = await seedConversation(env, projectId, {
    onBranch: true,
  });
  const started = await env.t.mutation(api.system.startExchange, {
    internalKey: KEY,
    conversationId,
    content: text,
    mode: "agent",
  });
  const branchId = started.branchId as Id<"branches">;
  const run = { messageId: started.assistantMessageId, runId: started.runId };
  const args = { internalKey: KEY, projectId, branchId, run };
  return { projectId, conversationId, branchId, run, args, started };
};

/** Settles the thread's run so the branch can be merged or discarded. */
const finishRun = (env: Env, run: { messageId: Id<"messages">; runId: string }) =>
  env.t.mutation(api.system.finishMessage, {
    internalKey: KEY,
    ...run,
    status: "completed",
  });

const readOnBranch = async (
  env: Env,
  projectId: Id<"projects">,
  branchId: Id<"branches">,
  path: string,
) => {
  const [result] = await env.t.query(api.system.readFiles, {
    internalKey: KEY,
    projectId,
    branchId,
    paths: [path],
  });
  return result.content ?? null;
};

describe("branch layer", () => {
  it("names the branch after the first message and links the thread", async () => {
    const env = setup();
    const { branchId, conversationId } = await branchThread(env);
    const branch = await env.t.run((ctx) => ctx.db.get(branchId));
    expect(branch).toMatchObject({
      name: "flint/add-a-dark-mode-toggle",
      status: "open",
      changes: 0,
      conversationId,
    });
    // A second thread with the same words gets its own name.
    const projectId = branch!.projectId;
    const other = await seedConversation(env, projectId, { onBranch: true });
    const started = await env.t.mutation(api.system.startExchange, {
      internalKey: KEY,
      conversationId: other,
      content: "Add a dark mode toggle",
      mode: "agent",
    });
    const second = await env.t.run((ctx) => ctx.db.get(started.branchId!));
    expect(second?.name).toBe("flint/add-a-dark-mode-toggle-2");
  });

  it("reads through to main and writes only to the layer", async () => {
    const env = setup();
    const { projectId, branchId, args } = await branchThread(env);

    await env.t.mutation(api.system.updateFile, {
      ...args,
      path: "src/app.ts",
      edits: [{ find: "const b = 2;", replace: "const b = 20;" }],
    });
    await env.t.mutation(api.system.createFiles, {
      ...args,
      files: [{ path: "src/new/theme.ts", content: "export const dark = 1;\n" }],
    });
    await env.t.mutation(api.system.deleteFiles, {
      ...args,
      paths: ["README.md"],
    });

    // Main is untouched.
    expect(await readFile(env, projectId, "src/app.ts")).toBe(FILES["src/app.ts"]);
    expect(await readFile(env, projectId, "src/new/theme.ts")).toBeNull();
    expect(await readFile(env, projectId, "README.md")).toBe("# Hello\n");

    // The branch sees its own changes over main.
    expect(await readOnBranch(env, projectId, branchId, "src/app.ts")).toContain(
      "const b = 20;",
    );
    expect(await readOnBranch(env, projectId, branchId, "src/util.ts")).toBe(
      FILES["src/util.ts"],
    );
    expect(await readOnBranch(env, projectId, branchId, "README.md")).toBeNull();

    const layer = await env.t.query(api.system.listBranchLayer, {
      internalKey: KEY,
      projectId,
      branchId,
    });
    expect(layer).toEqual(
      expect.arrayContaining([
        { path: "README.md", kind: "deleted" },
        { path: "src/app.ts", kind: "file" },
        { path: "src/new/theme.ts", kind: "file" },
      ]),
    );
    expect((await env.t.run((ctx) => ctx.db.get(branchId)))?.changes).toBe(3);

    // Search sees the branch's text, not main's, for changed files.
    const hits = await env.t.query(api.system.searchFiles, {
      internalKey: KEY,
      projectId,
      branchId,
      query: "dark",
    });
    expect(hits.map((hit) => hit.path)).toContain("src/new/theme.ts");
  });

  it("renames a folder on the branch as deletes plus adds", async () => {
    const env = setup();
    const { projectId, branchId, args } = await branchThread(env);
    await env.t.mutation(api.system.renameFile, {
      ...args,
      path: "src",
      newName: "lib",
    });
    expect(await readOnBranch(env, projectId, branchId, "lib/util.ts")).toBe(
      FILES["src/util.ts"],
    );
    expect(await readOnBranch(env, projectId, branchId, "src/util.ts")).toBeNull();
    expect(await readFile(env, projectId, "src/util.ts")).toBe(FILES["src/util.ts"]);
  });

  it("keeps a branch run off main and a main run off branches", async () => {
    const env = setup();
    const { projectId, run } = await branchThread(env);
    await expect(
      env.t.mutation(api.system.updateFile, {
        internalKey: KEY,
        projectId,
        run,
        path: "src/app.ts",
        content: "oops",
      }),
    ).rejects.toThrow(/works on a branch/);
    expect(await readFile(env, projectId, "src/app.ts")).toBe(FILES["src/app.ts"]);
  });

  it("dropping a change back to main's text removes the row", async () => {
    const env = setup();
    const { projectId, branchId, args } = await branchThread(env);
    await env.t.mutation(api.system.updateFile, {
      ...args,
      path: "src/util.ts",
      content: "changed\n",
    });
    await env.t.mutation(api.system.updateFile, {
      ...args,
      path: "src/util.ts",
      content: FILES["src/util.ts"],
    });
    const layer = await env.t.query(api.system.listBranchLayer, {
      internalKey: KEY,
      projectId,
      branchId,
    });
    expect(layer).toEqual([]);
  });
});

describe("parallel runs", () => {
  it("a new message only cancels its own thread's run", async () => {
    const env = setup();
    const first = await branchThread(env);
    const other = await seedConversation(env, first.projectId, {
      onBranch: true,
    });
    const second = await env.t.mutation(api.system.startExchange, {
      internalKey: KEY,
      conversationId: other,
      content: "Write tests",
      mode: "agent",
    });
    expect(second.cancelledMessageIds).toEqual([]);
    expect((await getDoc(env, first.run.messageId))?.status).toBe("processing");

    const again = await env.t.mutation(api.system.startExchange, {
      internalKey: KEY,
      conversationId: other,
      content: "Actually, write more tests",
      mode: "agent",
    });
    expect(again.cancelledMessageIds).toEqual([second.assistantMessageId]);
    expect((await getDoc(env, first.run.messageId))?.status).toBe("processing");
  });
});

describe("branch review", () => {
  it("lists the diff against main and undoes one hunk on the branch", async () => {
    const env = setup();
    const { projectId, branchId, args, run } = await branchThread(env);
    await env.t.mutation(api.system.updateFile, {
      ...args,
      path: "src/app.ts",
      content: "const a = 10;\nconst b = 2;\nconst c = 30;\n",
    });
    await finishRun(env, run);

    const changes = await env.asOwner.query(api.branches.changes, { branchId });
    expect(changes?.files).toEqual([
      expect.objectContaining({
        path: "src/app.ts",
        kind: "modified",
        added: 2,
        removed: 2,
        conflict: false,
        hunks: { pending: 2, kept: 0, undone: 0 },
      }),
    ]);

    await env.asOwner.mutation(api.branches.undoHunk, {
      branchId,
      path: "src/app.ts",
      hunkId: 0,
    });
    expect(await readOnBranch(env, projectId, branchId, "src/app.ts")).toBe(
      "const a = 1;\nconst b = 2;\nconst c = 30;\n",
    );
    await env.asOwner.mutation(api.branches.keepHunk, {
      branchId,
      path: "src/app.ts",
      hunkId: 1,
    });
    const after = await env.asOwner.query(api.branches.changes, { branchId });
    expect(after?.files[0].hunks).toEqual({ pending: 0, kept: 1, undone: 1 });
  });

  it("refuses strangers", async () => {
    const env = setup();
    const { branchId, run } = await branchThread(env);
    await finishRun(env, run);
    await expect(
      env.asStranger.mutation(api.branches.merge, { branchId }),
    ).rejects.toThrow();
  });
});

describe("merge", () => {
  it("applies edits, new files, folders and deletions to main", async () => {
    const env = setup();
    const { projectId, branchId, args, run } = await branchThread(env);
    await env.t.mutation(api.system.updateFile, {
      ...args,
      path: "src/app.ts",
      content: "merged\n",
    });
    await env.t.mutation(api.system.createFiles, {
      ...args,
      files: [{ path: "docs/guide/intro.md", content: "intro\n" }],
    });
    await env.t.mutation(api.system.createFolder, { ...args, path: "empty/dir" });
    await env.t.mutation(api.system.deleteFiles, {
      ...args,
      paths: ["README.md"],
    });

    await expect(
      env.asOwner.mutation(api.branches.merge, { branchId }),
    ).rejects.toThrow(/still working/);
    await finishRun(env, run);

    expect(await env.asOwner.mutation(api.branches.merge, { branchId })).toEqual({
      changed: 3,
    });
    expect(await readFile(env, projectId, "src/app.ts")).toBe("merged\n");
    expect(await readFile(env, projectId, "docs/guide/intro.md")).toBe("intro\n");
    expect(await readFile(env, projectId, "README.md")).toBeNull();
    const folder = await env.t.run((ctx) =>
      ctx.db
        .query("files")
        .withIndex("by_project_parent_name", (q) =>
          q.eq("projectId", projectId).eq("parentId", undefined).eq("name", "empty"),
        )
        .unique(),
    );
    expect(folder?.type).toBe("folder");

    const branch = await env.t.run((ctx) => ctx.db.get(branchId));
    expect(branch).toMatchObject({ status: "merged", changes: 0 });
    const rows = await env.t.run((ctx) =>
      ctx.db
        .query("branchFiles")
        .withIndex("by_branch_path", (q) => q.eq("branchId", branchId))
        .collect(),
    );
    expect(rows).toEqual([]);
  });

  it("reopens a merged branch when its thread gets a new message", async () => {
    const env = setup();
    const { conversationId, branchId, run } = await branchThread(env);
    await finishRun(env, run);
    await env.asOwner.mutation(api.branches.merge, { branchId });
    const next = await env.t.mutation(api.system.startExchange, {
      internalKey: KEY,
      conversationId,
      content: "One more thing",
      mode: "agent",
    });
    expect(next.branchId).toBe(branchId);
    expect((await env.t.run((ctx) => ctx.db.get(branchId)))?.status).toBe("open");
  });
});

describe("conflicts", () => {
  const conflicted = async (env: Env) => {
    const thread = await branchThread(env);
    await env.t.mutation(api.system.updateFile, {
      ...thread.args,
      path: "src/app.ts",
      content: "branch version\n",
    });
    await env.t.mutation(api.system.updateFile, {
      ...thread.args,
      path: "src/util.ts",
      content: "branch util\n",
    });
    await finishRun(env, thread.run);
    // Main changes the same file after the branch touched it.
    await writeFile(env, thread.projectId, "src/app.ts", "main version\n");
    return thread;
  };

  it("detects a file changed on both sides and refuses to merge", async () => {
    const env = setup();
    const { projectId, branchId } = await conflicted(env);

    const changes = await env.asOwner.query(api.branches.changes, { branchId });
    expect(
      Object.fromEntries(changes!.files.map((f) => [f.path, f.conflict])),
    ).toEqual({ "src/app.ts": true, "src/util.ts": false });

    const error = await env.asOwner
      .mutation(api.branches.merge, { branchId })
      .catch((caught: unknown) => caught);
    expect(error).toMatchObject({ data: { code: "conflicts", paths: ["src/app.ts"] } });
    // Nothing was half-applied.
    expect(await readFile(env, projectId, "src/util.ts")).toBe(FILES["src/util.ts"]);

    const sides = await env.asOwner.query(api.branches.conflictFile, {
      branchId,
      path: "src/app.ts",
    });
    expect(sides).toMatchObject({
      conflict: true,
      base: FILES["src/app.ts"],
      main: "main version\n",
      branch: "branch version\n",
    });
  });

  it("taking the branch's version merges it over main", async () => {
    const env = setup();
    const { projectId, branchId } = await conflicted(env);
    await env.asOwner.mutation(api.branches.resolve, {
      branchId,
      path: "src/app.ts",
      take: "branch",
    });
    await env.asOwner.mutation(api.branches.merge, { branchId });
    expect(await readFile(env, projectId, "src/app.ts")).toBe("branch version\n");
    expect(await readFile(env, projectId, "src/util.ts")).toBe("branch util\n");
  });

  it("taking main's version drops the branch's change", async () => {
    const env = setup();
    const { projectId, branchId } = await conflicted(env);
    await env.asOwner.mutation(api.branches.resolve, {
      branchId,
      path: "src/app.ts",
      take: "main",
    });
    await env.asOwner.mutation(api.branches.merge, { branchId });
    expect(await readFile(env, projectId, "src/app.ts")).toBe("main version\n");
    expect(await readFile(env, projectId, "src/util.ts")).toBe("branch util\n");
  });

  it("a main rename of a file the branch edited is a conflict", async () => {
    const env = setup();
    const { projectId, branchId, args, run } = await branchThread(env);
    await env.t.mutation(api.system.updateFile, {
      ...args,
      path: "README.md",
      content: "# Branch\n",
    });
    await finishRun(env, run);
    await env.t.mutation(api.system.renameFile, {
      internalKey: KEY,
      projectId,
      path: "README.md",
      newName: "README.txt",
    });
    const changes = await env.asOwner.query(api.branches.changes, { branchId });
    expect(changes?.files[0]).toMatchObject({ path: "README.md", conflict: true });
  });
});

describe("discard and cleanup", () => {
  it("discard deletes the layer and leaves main alone", async () => {
    const env = setup();
    const { projectId, branchId, args, run } = await branchThread(env);
    await env.t.mutation(api.system.updateFile, {
      ...args,
      path: "src/app.ts",
      content: "throwaway\n",
    });
    await finishRun(env, run);
    await env.asOwner.mutation(api.branches.discard, { branchId });

    expect(await readFile(env, projectId, "src/app.ts")).toBe(FILES["src/app.ts"]);
    const branch = await env.t.run((ctx) => ctx.db.get(branchId));
    expect(branch).toMatchObject({ status: "discarded", changes: 0 });
    const rows = await env.t.run((ctx) =>
      ctx.db
        .query("branchFiles")
        .withIndex("by_branch_path", (q) => q.eq("branchId", branchId))
        .collect(),
    );
    expect(rows).toEqual([]);
    // Writes to a discarded branch are refused.
    await expect(
      env.t.mutation(api.system.updateFile, {
        internalKey: KEY,
        projectId,
        branchId,
        path: "src/app.ts",
        content: "late",
      }),
    ).rejects.toThrow(/discarded/);
  });

  it("deleting the project removes its branches and their rows", async () => {
    const env = setup();
    const { projectId, args, run } = await branchThread(env);
    await env.t.mutation(api.system.updateFile, {
      ...args,
      path: "src/app.ts",
      content: "x\n",
    });
    await finishRun(env, run);
    await env.t.mutation(internal.projects.removeContents, { projectId });
    const left = await env.t.run(async (ctx) => ({
      branches: await ctx.db
        .query("branches")
        .withIndex("by_project", (q) => q.eq("projectId", projectId))
        .collect(),
      rows: await ctx.db
        .query("branchFiles")
        .withIndex("by_project", (q) => q.eq("projectId", projectId))
        .collect(),
    }));
    expect(left).toEqual({ branches: [], rows: [] });
  });
});
