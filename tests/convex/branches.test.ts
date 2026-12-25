import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api, internal } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import {
  getDoc,
  readFile,
  seedConversation,
  seedProject,
  writeFile,
} from "./seed";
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
const finishRun = (
  env: Env,
  run: { messageId: Id<"messages">; runId: string },
) =>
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
  it("takes back an undo of one file's changes", async () => {
    const env = setup();
    const { projectId, branchId, run, args } = await branchThread(env);
    await env.t.mutation(api.system.updateFile, {
      ...args,
      path: "src/app.ts",
      edits: [{ find: "const b = 2;", replace: "const b = 20;" }],
    });
    await finishRun(env, run);
    const read = () => readOnBranch(env, projectId, branchId, "src/app.ts");
    const changed = await read();

    const { undoId } = await env.asOwner.mutation(api.branches.undoFile, {
      branchId,
      path: "src/app.ts",
    });
    expect(await read()).toBe(FILES["src/app.ts"]);
    await env.asOwner.mutation(api.checkpoints.undoRevert, {
      revertId: undoId!,
    });
    expect(await read()).toBe(changed);
  });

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
      files: [
        { path: "src/new/theme.ts", content: "export const dark = 1;\n" },
      ],
    });
    await env.t.mutation(api.system.deleteFiles, {
      ...args,
      paths: ["README.md"],
    });

    // Main is untouched.
    expect(await readFile(env, projectId, "src/app.ts")).toBe(
      FILES["src/app.ts"],
    );
    expect(await readFile(env, projectId, "src/new/theme.ts")).toBeNull();
    expect(await readFile(env, projectId, "README.md")).toBe("# Hello\n");

    // The branch sees its own changes over main.
    expect(
      await readOnBranch(env, projectId, branchId, "src/app.ts"),
    ).toContain("const b = 20;");
    expect(await readOnBranch(env, projectId, branchId, "src/util.ts")).toBe(
      FILES["src/util.ts"],
    );
    expect(
      await readOnBranch(env, projectId, branchId, "README.md"),
    ).toBeNull();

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
    expect(
      await readOnBranch(env, projectId, branchId, "src/util.ts"),
    ).toBeNull();
    expect(await readFile(env, projectId, "src/util.ts")).toBe(
      FILES["src/util.ts"],
    );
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
    expect(await readFile(env, projectId, "src/app.ts")).toBe(
      FILES["src/app.ts"],
    );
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
    expect(second.cancelledRuns).toEqual([]);
    expect((await getDoc(env, first.run.messageId))?.status).toBe("processing");

    const again = await env.t.mutation(api.system.startExchange, {
      internalKey: KEY,
      conversationId: other,
      content: "Actually, write more tests",
      mode: "agent",
    });
    expect(again.cancelledRuns).toEqual([
      { messageId: second.assistantMessageId, runId: second.runId },
    ]);
    expect((await getDoc(env, first.run.messageId))?.status).toBe("processing");
  });
});

describe("branch review", () => {
  it("gives a file another version when the agent changes it again", async () => {
    const env = setup();
    const { branchId, args } = await branchThread(env);
    const write = (content: string) =>
      env.t.mutation(api.system.updateFile, {
        ...args,
        path: "src/app.ts",
        content,
      });
    const version = async () =>
      (await env.asOwner.query(api.branches.changes, { branchId }))?.files[0]
        .version;
    await write("const a = 10;\n");
    const first = await version();
    expect(first).toBeTruthy();
    expect(await version()).toBe(first);
    await write("const a = 11;\n");
    expect(await version()).not.toBe(first);
  });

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
    await env.t.mutation(api.system.createFolder, {
      ...args,
      path: "empty/dir",
    });
    await env.t.mutation(api.system.deleteFiles, {
      ...args,
      paths: ["README.md"],
    });

    await expect(
      env.asOwner.mutation(api.branches.merge, { branchId }),
    ).rejects.toThrow(/still working/);
    await finishRun(env, run);

    expect(
      await env.asOwner.mutation(api.branches.merge, { branchId }),
    ).toEqual({
      changed: 3,
    });
    expect(await readFile(env, projectId, "src/app.ts")).toBe("merged\n");
    expect(await readFile(env, projectId, "docs/guide/intro.md")).toBe(
      "intro\n",
    );
    expect(await readFile(env, projectId, "README.md")).toBeNull();
    const folder = await env.t.run((ctx) =>
      ctx.db
        .query("files")
        .withIndex("by_project_parent_name", (q) =>
          q
            .eq("projectId", projectId)
            .eq("parentId", undefined)
            .eq("name", "empty"),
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
    expect((await env.t.run((ctx) => ctx.db.get(branchId)))?.status).toBe(
      "open",
    );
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
    expect(error).toMatchObject({
      data: { code: "conflicts", paths: ["src/app.ts"] },
    });
    // Nothing was half-applied.
    expect(await readFile(env, projectId, "src/util.ts")).toBe(
      FILES["src/util.ts"],
    );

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
    expect(await readFile(env, projectId, "src/app.ts")).toBe(
      "branch version\n",
    );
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

  it("a merged text settles the conflict and goes to main", async () => {
    const env = setup();
    const { projectId, branchId } = await conflicted(env);
    const file = {
      branchId,
      path: "src/app.ts",
      content: "main and branch\n",
      main: "main version\n",
      branch: "branch version\n",
    };
    await expect(
      env.asStranger.mutation(api.branches.resolveMerged, file),
    ).rejects.toThrow();
    await env.asOwner.mutation(api.branches.resolveMerged, file);
    await env.asOwner.mutation(api.branches.merge, { branchId });
    expect(await readFile(env, projectId, "src/app.ts")).toBe(
      "main and branch\n",
    );
  });

  it("refuses a text merged from versions that changed since", async () => {
    const env = setup();
    const { projectId, branchId } = await conflicted(env);
    await writeFile(env, projectId, "src/app.ts", "newer main\n");
    await expect(
      env.asOwner.mutation(api.branches.resolveMerged, {
        branchId,
        path: "src/app.ts",
        content: "main and branch\n",
        main: "main version\n",
        branch: "branch version\n",
      }),
    ).rejects.toThrow("changed while you were merging");
    const changes = await env.asOwner.query(api.branches.changes, { branchId });
    expect(changes?.files.some((file) => file.conflict)).toBe(true);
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
    expect(changes?.files[0]).toMatchObject({
      path: "README.md",
      conflict: true,
    });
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

    expect(await readFile(env, projectId, "src/app.ts")).toBe(
      FILES["src/app.ts"],
    );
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
      undo: await ctx.db
        .query("branchUndo")
        .withIndex("by_project", (q) => q.eq("projectId", projectId))
        .collect(),
    }));
    expect(left).toEqual({ branches: [], rows: [], undo: [] });
  });
});

describe("editing an earlier message", () => {
  const userMessages = (env: Env, conversationId: Id<"conversations">) =>
    env.t.run((ctx) =>
      ctx.db
        .query("messages")
        .withIndex("by_conversation", (q) =>
          q.eq("conversationId", conversationId),
        )
        .filter((q) => q.eq(q.field("role"), "user"))
        .collect(),
    );

  it("undoes the later runs on the branch, newest first", async () => {
    const env = setup();
    const { projectId, conversationId, branchId, args, run } =
      await branchThread(env);
    await env.t.mutation(api.system.updateFile, {
      ...args,
      path: "src/app.ts",
      content: "first run\n",
    });
    await env.t.mutation(api.system.createFiles, {
      ...args,
      files: [{ path: "src/new.ts", content: "new\n" }],
    });
    await finishRun(env, run);

    const second = await env.t.mutation(api.system.startExchange, {
      internalKey: KEY,
      conversationId,
      content: "Now tidy up",
      mode: "agent",
    });
    const run2 = { messageId: second.assistantMessageId, runId: second.runId };
    const args2 = { ...args, run: run2 };
    await env.t.mutation(api.system.updateFile, {
      ...args2,
      path: "src/app.ts",
      content: "second run\n",
    });
    await env.t.mutation(api.system.deleteFiles, {
      ...args2,
      paths: ["README.md", "src/new.ts"],
    });
    await finishRun(env, run2);

    // The timeline knows which run changed what on the branch.
    const runs = await env.asOwner.query(api.branches.runChanges, {
      conversationId,
    });
    expect(runs?.byRun[run.messageId]).toEqual(
      expect.arrayContaining([{ path: "src/app.ts", kind: "modified" }]),
    );
    expect(runs?.byRun[run2.messageId]).toEqual(
      expect.arrayContaining([
        { path: "src/app.ts", kind: "modified" },
        { path: "README.md", kind: "deleted" },
      ]),
    );

    const [firstMessage, secondMessage] = await userMessages(
      env,
      conversationId,
    );
    await env.asOwner.mutation(api.conversations.rewindTo, {
      messageId: secondMessage._id,
    });
    expect(await readOnBranch(env, projectId, branchId, "src/app.ts")).toBe(
      "first run\n",
    );
    expect(await readOnBranch(env, projectId, branchId, "src/new.ts")).toBe(
      "new\n",
    );
    expect(await readOnBranch(env, projectId, branchId, "README.md")).toBe(
      "# Hello\n",
    );
    expect((await env.t.run((ctx) => ctx.db.get(branchId)))?.changes).toBe(2);

    await env.asOwner.mutation(api.conversations.rewindTo, {
      messageId: firstMessage._id,
    });
    expect(await readOnBranch(env, projectId, branchId, "src/app.ts")).toBe(
      FILES["src/app.ts"],
    );
    expect(
      await readOnBranch(env, projectId, branchId, "src/new.ts"),
    ).toBeNull();
    const left = await env.t.run(async (ctx) => ({
      rows: await ctx.db
        .query("branchFiles")
        .withIndex("by_branch_path", (q) => q.eq("branchId", branchId))
        .collect(),
      undo: await ctx.db
        .query("branchUndo")
        .withIndex("by_branch", (q) => q.eq("branchId", branchId))
        .collect(),
    }));
    expect(left).toEqual({ rows: [], undo: [] });
    expect((await env.t.run((ctx) => ctx.db.get(branchId)))?.changes).toBe(0);
    // Main never moved.
    expect(await readFile(env, projectId, "src/app.ts")).toBe(
      FILES["src/app.ts"],
    );
  });

  it("a reopened branch starts clean even if a purge is still pending", async () => {
    const env = setup();
    const { projectId, conversationId, branchId, args, run } =
      await branchThread(env);
    await env.t.mutation(api.system.updateFile, {
      ...args,
      path: "src/app.ts",
      content: "old work\n",
    });
    await finishRun(env, run);
    await env.asOwner.mutation(api.branches.discard, { branchId });
    // A leftover row the background purge hasn't reached yet.
    await env.t.run((ctx) =>
      ctx.db.insert("branchFiles", {
        branchId,
        projectId,
        path: "src/util.ts",
        kind: "file",
        content: "stale\n",
        baseExisted: true,
        baseContent: FILES["src/util.ts"],
        updatedAt: Date.now(),
      }),
    );

    // Records are told apart by time: the new work can't be in the same
    // millisecond as the old.
    const discardedAt = Date.now();
    await vi.waitUntil(() => Date.now() > discardedAt, { interval: 1 });

    const next = await env.t.mutation(api.system.startExchange, {
      internalKey: KEY,
      conversationId,
      content: "Start over",
      mode: "agent",
    });
    expect(await readOnBranch(env, projectId, branchId, "src/util.ts")).toBe(
      FILES["src/util.ts"],
    );
    const run2 = { messageId: next.assistantMessageId, runId: next.runId };
    await env.t.mutation(api.system.updateFile, {
      ...args,
      run: run2,
      path: "README.md",
      content: "new work\n",
    });
    // The purge that was queued by the discard leaves the new work alone.
    await env.t.mutation(internal.branches.purgeEntries, { branchId });
    expect(await readOnBranch(env, projectId, branchId, "README.md")).toBe(
      "new work\n",
    );
    const undo = await env.t.run((ctx) =>
      ctx.db
        .query("branchUndo")
        .withIndex("by_branch", (q) => q.eq("branchId", branchId))
        .collect(),
    );
    expect(undo.map((record) => record.messageId)).toEqual([run2.messageId]);
  });
});

describe("editor on a branch", () => {
  it("opens and saves a file only the branch has, by path", async () => {
    const env = setup();
    const { projectId, branchId, args, run } = await branchThread(env);
    await env.t.mutation(api.system.createFiles, {
      ...args,
      files: [{ path: "notes/only-here.md", content: "draft\n" }],
    });
    await env.t.mutation(api.system.deleteFiles, {
      ...args,
      paths: ["README.md"],
    });
    await finishRun(env, run);

    expect(
      await env.asOwner.query(api.branches.fileAtPath, {
        branchId,
        path: "notes/only-here.md",
      }),
    ).toMatchObject({
      name: "only-here.md",
      content: "draft\n",
      status: "open",
    });
    await env.asOwner.mutation(api.branches.savePath, {
      branchId,
      path: "notes/only-here.md",
      content: "edited\n",
    });
    expect(
      await readOnBranch(env, projectId, branchId, "notes/only-here.md"),
    ).toBe("edited\n");
    expect(await readFile(env, projectId, "notes/only-here.md")).toBeNull();

    // Deleted on the branch: nothing to open or save.
    expect(
      await env.asOwner.query(api.branches.fileAtPath, {
        branchId,
        path: "README.md",
      }),
    ).toBeNull();
    await expect(
      env.asOwner.mutation(api.branches.savePath, {
        branchId,
        path: "README.md",
        content: "back\n",
      }),
    ).rejects.toThrow(/deleted on the branch/);
    await expect(
      env.asStranger.query(api.branches.fileAtPath, {
        branchId,
        path: "notes/only-here.md",
      }),
    ).rejects.toThrow();
  });
});

describe("search on a branch", () => {
  it("searches a file the branch changed and main deleted since", async () => {
    const env = setup();
    const { projectId, branchId, run, args } = await branchThread(env);
    await env.t.mutation(api.system.updateFile, {
      ...args,
      path: "src/util.ts",
      content: "export const flag = true;\n",
    });
    await finishRun(env, run);
    const util = await env.t.run((ctx) =>
      ctx.db
        .query("files")
        .filter((q) => q.eq(q.field("name"), "util.ts"))
        .unique(),
    );
    await env.asOwner.mutation(api.files.deleteFile, { id: util!._id });

    const found = await env.asOwner.query(api.search.searchContent, {
      projectId,
      query: "flag",
      options: { matchCase: false, wholeWord: false, regex: false },
      branchId,
    });
    expect(found).toMatchObject({
      ok: true,
      files: [{ path: "src/util.ts", fileId: null }],
    });
  });

  it("finds and replaces the branch's text, leaving main alone", async () => {
    const env = setup();
    const { projectId, branchId, args, run } = await branchThread(env);
    await env.t.mutation(api.system.updateFile, {
      ...args,
      path: "src/app.ts",
      edits: [{ find: "const b = 2;", replace: "const flag = 2;" }],
    });
    await env.t.mutation(api.system.createFiles, {
      ...args,
      files: [{ path: "notes/flag.md", content: "flag here\n" }],
    });
    await env.t.mutation(api.system.updateFile, {
      ...args,
      path: "src/util.ts",
      edits: [{ find: "util = true", replace: "util = flag" }],
    });
    await env.t.mutation(api.system.deleteFiles, {
      ...args,
      paths: ["src/util.ts"],
    });
    await finishRun(env, run);
    const options = { matchCase: false, wholeWord: false, regex: false };

    // Main has no "flag"; the branch has it in an edited and a new file.
    const onMain = await env.asOwner.query(api.search.searchContent, {
      projectId,
      query: "flag",
      options,
    });
    expect(onMain).toMatchObject({ ok: true, files: [] });
    const onBranch = await env.asOwner.query(api.search.searchContent, {
      projectId,
      query: "flag",
      options,
      branchId,
    });
    if (!onBranch.ok) throw new Error(onBranch.error);
    const byPath = new Map(onBranch.files.map((file) => [file.path, file]));
    expect([...byPath.keys()].sort()).toEqual(["notes/flag.md", "src/app.ts"]);
    expect(byPath.get("notes/flag.md")?.fileId).toBeNull();
    expect(byPath.get("src/app.ts")?.fileId).not.toBeNull();
    // A file deleted on the branch is not searched.
    const util = await env.asOwner.query(api.search.searchContent, {
      projectId,
      query: "util",
      options,
      branchId,
    });
    expect(util).toMatchObject({ ok: true, files: [] });

    const outcome = await env.asOwner.mutation(api.search.replaceInFiles, {
      projectId,
      fileIds: [byPath.get("src/app.ts")!.fileId!],
      paths: ["notes/flag.md"],
      query: "flag",
      replacement: "toggle",
      options,
      branchId,
    });
    expect(outcome).toEqual({ replacements: 2, filesChanged: 2 });
    expect(await readOnBranch(env, projectId, branchId, "src/app.ts")).toBe(
      "const a = 1;\nconst toggle = 2;\nconst c = 3;\n",
    );
    expect(await readOnBranch(env, projectId, branchId, "notes/flag.md")).toBe(
      "toggle here\n",
    );
    expect(await readFile(env, projectId, "src/app.ts")).toBe(
      FILES["src/app.ts"],
    );

    // A stranger can't replace on someone else's branch.
    await expect(
      env.asStranger.mutation(api.search.replaceInFiles, {
        projectId,
        fileIds: [],
        paths: ["notes/flag.md"],
        query: "toggle",
        replacement: "x",
        options,
        branchId,
      }),
    ).rejects.toThrow();
  });
});
