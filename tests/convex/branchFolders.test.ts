import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { readFile, seedConversation, seedProject } from "./seed";
import { setup } from "./setup";

const KEY = "test-internal-key";
type Env = ReturnType<typeof setup>;

beforeEach(() => {
  vi.stubEnv("FLINT_CONVEX_INTERNAL_KEY", KEY);
});
afterEach(() => {
  vi.unstubAllEnvs();
});

const FILES = { "src/app.ts": "app\n", "src/util.ts": "util\n", README: "hi" };

/** A branch thread whose run deleted the folder "src". */
const deletedFolder = async (env: Env) => {
  const projectId = await seedProject(env, FILES);
  const conversationId = await seedConversation(env, projectId, {
    onBranch: true,
  });
  const started = await env.t.mutation(api.system.startExchange, {
    internalKey: KEY,
    conversationId,
    content: "Start over",
    mode: "agent",
  });
  const branchId = started.branchId as Id<"branches">;
  const run = { messageId: started.assistantMessageId, runId: started.runId };
  const args = { internalKey: KEY, projectId, branchId, run };
  await env.t.mutation(api.system.deleteFiles, { ...args, paths: ["src"] });
  return { projectId, branchId, run, args };
};

describe("a folder deleted on a branch and filled again", () => {
  it("is there again, and can be renamed and deleted", async () => {
    const env = setup();
    const { args, projectId, branchId, run } = await deletedFolder(env);
    await env.t.mutation(api.system.createFile, {
      ...args,
      path: "src/new.ts",
      content: "new\n",
    });
    // A file can't take the folder's name.
    await expect(
      env.t.mutation(api.system.createFile, {
        ...args,
        path: "src",
        content: "a file",
      }),
    ).rejects.toThrow("already exists");
    await env.t.mutation(api.system.renameFile, {
      ...args,
      path: "src",
      newName: "lib",
    });
    await env.t.mutation(api.system.finishMessage, {
      internalKey: KEY,
      ...run,
      status: "completed",
    });
    await env.asOwner.mutation(api.branches.merge, { branchId });
    expect(await readFile(env, projectId, "lib/new.ts")).toBe("new\n");
    expect(await readFile(env, projectId, "src/app.ts")).toBeNull();
  });

  it("is there again when a file comes back as it was", async () => {
    const env = setup();
    const { args } = await deletedFolder(env);
    await env.t.mutation(api.system.createFile, {
      ...args,
      path: "src/app.ts",
      content: FILES["src/app.ts"],
    });
    const [gone] = await env.t.mutation(api.system.deleteFiles, {
      ...args,
      paths: ["src"],
    });
    expect(gone.error).toBeUndefined();
  });
});

describe("a file replaced by a folder of the same name on a branch", () => {
  it("shows the folder there, and nothing in the file's tab", async () => {
    const env = setup();
    const { args, branchId, projectId } = await deletedFolder(env);
    const fileId = await env.asOwner.query(api.branches.mainFileId, {
      projectId,
      path: "README",
    });
    await env.t.mutation(api.system.deleteFiles, {
      ...args,
      paths: ["README"],
    });
    await env.t.mutation(api.system.createFile, {
      ...args,
      path: "README/intro.md",
      content: "intro",
    });
    await expect(
      env.t.mutation(api.system.createFile, {
        ...args,
        path: "README",
        content: "hi",
      }),
    ).rejects.toThrow("already exists");
    expect(
      await env.asOwner.query(api.branches.fileOnBranch, {
        branchId,
        fileId: fileId!,
      }),
    ).toBeNull();
  });
});

describe("a file too large for a branch", () => {
  it("leaves nothing behind when creating several files", async () => {
    const env = setup();
    const { args, projectId, branchId } = await deletedFolder(env);
    const results = await env.t.mutation(api.system.createFiles, {
      ...args,
      files: [
        { path: "ok.ts", content: "ok" },
        { path: "big.json", content: "x".repeat(600_000) },
      ],
    });
    expect(results[1].error).toContain("too large");
    const [read] = await env.t.query(api.system.readFiles, {
      internalKey: KEY,
      projectId,
      branchId,
      paths: ["big.json"],
    });
    expect(read.error).toContain("does not exist");
  });
});
