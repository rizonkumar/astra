import { describe, expect, it } from "vitest";

import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { seedConversation, seedProject } from "./seed";
import { OWNER, setup, STRANGER } from "./setup";

const seed = async () => {
  const env = setup();
  const projectId = await seedProject(env, {
    "README.md": "hi",
    "Docs/a.png": "a",
  });
  const ask = (folder: string, conversationId?: Id<"conversations">) =>
    env.asOwner.query(api.files.addTarget, {
      projectId,
      folder,
      conversationId,
    });
  return { env, projectId, ask };
};

describe("addTarget", () => {
  it("finds the folder as it is spelled, with the names in it", async () => {
    const { ask } = await seed();
    expect(await ask("docs")).toEqual({
      path: "Docs",
      exists: true,
      taken: ["a.png"],
      blocked: null,
    });
    expect((await ask(""))?.taken.sort()).toEqual(["Docs", "README.md"]);
  });

  it("says when the folder is new or a file is in the way", async () => {
    const { ask } = await seed();
    expect(await ask("docs/new/deep")).toMatchObject({
      path: "Docs/new/deep",
      exists: false,
      taken: [],
    });
    expect((await ask("README.md/x"))?.blocked).toBe("README.md");
  });

  it("counts what the thread's branch has or deleted as taken", async () => {
    const { env, projectId, ask } = await seed();
    const row = { projectId, baseExisted: false, updatedAt: Date.now() };
    const branchId = await env.t.run(async (ctx) => {
      const id = await ctx.db.insert("branches", {
        projectId,
        ownerId: OWNER,
        name: "flint/x",
        status: "open",
        baseAt: Date.now(),
        changes: 0,
        updatedAt: Date.now(),
      });
      for (const [path, kind] of [
        ["Docs/b.png", "file"],
        ["Docs/sub/c.png", "file"],
        ["gone", "deleted"],
      ] as const) {
        await ctx.db.insert("branchFiles", {
          ...row,
          branchId: id,
          path,
          kind,
        });
      }
      return id;
    });
    const thread = await seedConversation(env, projectId, {
      onBranch: true,
      branchId,
    });
    expect((await ask("Docs", thread))?.taken.sort()).toEqual([
      "a.png",
      "b.png",
      "sub",
    ]);
    expect((await ask("gone/x", thread))?.blocked).toBe("gone");
    expect((await ask("Docs"))?.taken).toEqual(["a.png"]);
  });

  it("answers only those who may add files", async () => {
    const { env, projectId } = await seed();
    const asStranger = () =>
      env.asStranger.query(api.files.addTarget, { projectId, folder: "" });
    expect(await asStranger()).toBeNull();
    const join = (role: "viewer" | "editor") =>
      env.t.run(async (ctx) => {
        const old = await ctx.db.query("projectMembers").first();
        if (old) await ctx.db.delete(old._id);
        await ctx.db.insert("projectMembers", {
          projectId,
          userId: STRANGER,
          name: "Guest",
          role,
        });
      });
    await join("viewer");
    expect(await asStranger()).toBeNull();
    await join("editor");
    expect(await asStranger()).not.toBeNull();
  });
});
