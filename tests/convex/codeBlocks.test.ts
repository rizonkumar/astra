import { describe, expect, it } from "vitest";

import { api } from "../../convex/_generated/api";
import { readFile, seedConversation, seedMessage, seedProject } from "./seed";
import { setup } from "./setup";

type Env = ReturnType<typeof setup>;

const reply = async (
  env: Env,
  status: "completed" | "processing" = "completed",
) => {
  const projectId = await seedProject(env, { "src/a.ts": "a1\na2\n" });
  const conversationId = await seedConversation(env, projectId);
  const messageId = await seedMessage(env, conversationId, projectId, {
    status,
  });
  return { projectId, messageId };
};

const review = (env: Env, messageId: Parameters<typeof seedMessage>[1]) =>
  env.asOwner.query(api.checkpoints.listByMessage, {
    messageId: messageId as never,
  });

describe("codeBlocks.apply", () => {
  it("writes the block as a pending change of the reply", async () => {
    const env = setup();
    const { projectId, messageId } = await reply(env);
    await env.asOwner.mutation(api.codeBlocks.apply, {
      messageId,
      path: "./src/a.ts",
      content: "a1\nA2\n",
    });
    expect(await readFile(env, projectId, "src/a.ts")).toBe("a1\nA2\n");
    const result = await review(env, messageId as never);
    expect(result.files.map((f) => [f.path, f.kind, f.status])).toEqual([
      ["src/a.ts", "modified", "pending"],
    ]);
  });

  it("creates a missing file and its folders, undone together", async () => {
    const env = setup();
    const { projectId, messageId } = await reply(env);
    await env.asOwner.mutation(api.codeBlocks.apply, {
      messageId,
      path: "src/new/b.ts",
      content: "export {}\n",
    });
    expect(await readFile(env, projectId, "src/new/b.ts")).toBe("export {}\n");
    const files = (await review(env, messageId as never)).files;
    expect(files.map((f) => [f.path, f.kind])).toEqual([
      ["src/new/b.ts", "added"],
    ]);
    await env.asOwner.mutation(api.checkpoints.revertRun, { messageId });
    expect(await readFile(env, projectId, "src/new/b.ts")).toBeNull();
  });

  it("reviews a second apply against the file before the reply", async () => {
    const env = setup();
    const { projectId, messageId } = await reply(env);
    for (const content of ["a1\nX\n", "a1\nY\n"]) {
      await env.asOwner.mutation(api.codeBlocks.apply, {
        messageId,
        path: "src/a.ts",
        content,
      });
    }
    await env.asOwner.mutation(api.checkpoints.revertRun, { messageId });
    expect(await readFile(env, projectId, "src/a.ts")).toBe("a1\na2\n");
  });

  it("does nothing when the file already matches", async () => {
    const env = setup();
    const { messageId } = await reply(env);
    const result = await env.asOwner.mutation(api.codeBlocks.apply, {
      messageId,
      path: "src/a.ts",
      content: "a1\na2\n",
    });
    expect(result).toMatchObject({ unchanged: true });
    expect((await review(env, messageId as never)).files).toEqual([]);
  });

  it("waits for a running reply and refuses strangers", async () => {
    const env = setup();
    const running = await reply(env, "processing");
    await expect(
      env.asOwner.mutation(api.codeBlocks.apply, {
        messageId: running.messageId,
        path: "src/a.ts",
        content: "x",
      }),
    ).rejects.toThrow(/finish/);
    const done = await reply(env);
    await expect(
      env.asStranger.mutation(api.codeBlocks.apply, {
        messageId: done.messageId,
        path: "src/a.ts",
        content: "x",
      }),
    ).rejects.toThrow();
  });

  it("refuses folders and paths that leave the project", async () => {
    const env = setup();
    const { messageId } = await reply(env);
    await expect(
      env.asOwner.mutation(api.codeBlocks.apply, {
        messageId,
        path: "src",
        content: "x",
      }),
    ).rejects.toThrow(/folder/);
    await expect(
      env.asOwner.mutation(api.codeBlocks.apply, {
        messageId,
        path: "../etc/passwd",
        content: "x",
      }),
    ).rejects.toThrow();
  });
});
