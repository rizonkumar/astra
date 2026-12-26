import { describe, expect, it } from "vitest";

import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import {
  seedCheckpoint,
  seedCommand,
  seedConversation,
  seedMessage,
  seedProject,
} from "./seed";
import { setup } from "./setup";

type Env = ReturnType<typeof setup>;

/** A thread whose latest reply has `reply` fields, keyed by its title. */
const thread = async (
  env: Env,
  projectId: Id<"projects">,
  title: string,
  conversation: Parameters<typeof seedConversation>[2],
  reply?: Parameters<typeof seedMessage>[3],
) => {
  const conversationId = await seedConversation(env, projectId, {
    title,
    ...conversation,
  });
  await seedMessage(env, conversationId, projectId, {
    role: "user",
    content: "Do the thing",
  });
  const replyId = reply
    ? await seedMessage(env, conversationId, projectId, reply)
    : undefined;
  return { conversationId, replyId };
};

const board = async (env: Env) => {
  const rows = await env.asOwner.query(api.threadBoard.board, {});
  return Object.fromEntries(rows.map((row) => [row.title, row]));
};

describe("threadBoard.board", () => {
  it("is empty when signed out", async () => {
    const env = setup();
    expect(await env.t.query(api.threadBoard.board, {})).toEqual([]);
  });

  it("only lists the signed-in user's threads, most recent first", async () => {
    const env = setup();
    const projectId = await seedProject(env);
    await seedConversation(env, projectId, { title: "old", updatedAt: 1 });
    await seedConversation(env, projectId, { title: "new", updatedAt: 2 });
    await seedConversation(env, projectId, {
      title: "theirs",
      ownerId: "someone_else",
      updatedAt: 3,
    });
    const rows = await env.asOwner.query(api.threadBoard.board, {});
    expect(rows.map((r) => r.title)).toEqual(["new", "old"]);
    expect(rows[0].projectId).toBe(projectId);
  });

  it("groups threads by state", async () => {
    const env = setup();
    const projectId = await seedProject(env, { "a.ts": "after" });

    await thread(
      env,
      projectId,
      "working",
      { status: "processing" },
      {
        status: "processing",
        toolActivity: [
          { tool: "editFile", summary: "Edited a.ts", status: "ok" },
        ],
      },
    );
    await thread(
      env,
      projectId,
      "needs you",
      { status: "processing", awaitingAnswer: true },
      {
        status: "processing",
        questions: { items: [{ question: "Which?", options: ["A"] }] },
      },
    );
    const review = await thread(
      env,
      projectId,
      "review",
      {
        status: "completed",
      },
      { status: "completed", content: "## Done\nChanged **a.ts**" },
    );
    const reviewReply = await env.t.run((ctx) => ctx.db.get(review.replyId!));
    await seedCheckpoint(env, reviewReply!, "a.ts", { before: "before" });
    await seedCheckpoint(env, reviewReply!, "src", { isFolder: true });

    const accepted = await thread(
      env,
      projectId,
      "done",
      {
        status: "completed",
      },
      {
        status: "completed",
        content: "```css\na {}\n```\nAll [good](http://x).",
      },
    );
    const acceptedReply = await env.t.run((ctx) =>
      ctx.db.get(accepted.replyId!),
    );
    await seedCheckpoint(env, acceptedReply!, "a.ts", { status: "accepted" });

    await thread(
      env,
      projectId,
      "failed",
      { status: "failed" },
      {
        status: "failed",
        error: "Rate limited\nmore detail",
      },
    );
    await thread(
      env,
      projectId,
      "interrupted",
      { status: "failed" },
      {
        status: "failed",
        errorCode: "interrupted",
        error: "The run stopped responding.",
      },
    );
    await thread(
      env,
      projectId,
      "stopped",
      { status: "cancelled" },
      {
        status: "cancelled",
        modelId: "ollama:llama3.2",
      },
    );

    const rows = await board(env);
    expect(
      Object.fromEntries(
        Object.entries(rows).map(([title, row]) => [title, row.state]),
      ),
    ).toEqual({
      working: "working",
      "needs you": "needs_you",
      review: "review",
      done: "done",
      failed: "failed",
      interrupted: "interrupted",
      stopped: "stopped",
    });

    expect(rows.review).toMatchObject({
      pending: 1,
      summary: "Done",
    });
    expect(rows.done).toMatchObject({ pending: 0, summary: "All good." });
    expect(rows.failed.summary).toBe("Rate limited");
    expect(rows.interrupted.summary).toBe("Interrupted");
    expect(rows.stopped).toMatchObject({
      summary: "Stopped",
      modelId: "ollama:llama3.2",
    });
    expect(rows.working).toMatchObject({
      pending: 0,
      summary: "",
    });
  });

  it("treats a stopped run's open question as finished, not waiting", async () => {
    const env = setup();
    const projectId = await seedProject(env);
    await thread(
      env,
      projectId,
      "t",
      { status: "cancelled" },
      {
        status: "cancelled",
        questions: { items: [{ question: "?", options: [] }] },
      },
    );
    expect((await board(env)).t.state).toBe("stopped");
  });

  describe("live activity of a running thread", () => {
    const running = async (
      reply?: Parameters<typeof seedMessage>[3],
      command?: Parameters<typeof seedCommand>[2],
    ) => {
      const env = setup();
      const projectId = await seedProject(env);
      const { conversationId, replyId } = await thread(
        env,
        projectId,
        "t",
        { status: "processing" },
        reply && { status: "processing", ...reply },
      );
      if (command && replyId) {
        await seedCommand(env, { _id: replyId, projectId }, command);
      }
      const live = await env.asOwner.query(api.threadBoard.live, {
        conversationId,
      });
      return live?.activity;
    };

    it("is Starting before the reply exists", async () => {
      expect(await running()).toBe("Starting");
    });

    it("names an open command first", async () => {
      expect(
        await running(
          {
            toolActivity: [
              { tool: "readFiles", summary: "Read 2 files", status: "ok" },
            ],
          },
          { command: "npm run build", status: "queued" },
        ),
      ).toBe("Running npm run build");
    });

    it("ignores a finished command and uses the last tool call", async () => {
      expect(
        await running(
          {
            toolActivity: [
              {
                tool: "searchFiles",
                summary: "Searched for foo",
                status: "ok",
              },
            ],
          },
          { command: "ls", status: "completed" },
        ),
      ).toBe("Searching for foo");
    });

    it("uses the in-progress plan step after a plan update", async () => {
      expect(
        await running({
          toolActivity: [
            { tool: "updatePlan", summary: "Updated the plan", status: "ok" },
          ],
          plan: [
            { title: "Read code", status: "done" },
            { title: "Write tests", status: "in_progress" },
          ],
        }),
      ).toBe("Write tests");
    });

    it("counts the plan's finished steps, and is null once the run ended", async () => {
      const env = setup();
      const projectId = await seedProject(env);
      const plan = [
        { title: "Read code", status: "done" as const },
        { title: "Write tests", status: "in_progress" as const },
      ];
      const { conversationId } = await thread(
        env,
        projectId,
        "t",
        { status: "processing" },
        { status: "processing", plan },
      );
      const live = () =>
        env.asOwner.query(api.threadBoard.live, { conversationId });
      expect((await live())?.steps).toEqual({ done: 1, total: 2 });
      await env.t.run((ctx) =>
        ctx.db.patch(conversationId, { status: "completed" }),
      );
      expect(await live()).toBeNull();
    });

    it("refuses people outside the project", async () => {
      const env = setup();
      const projectId = await seedProject(env);
      const { conversationId } = await thread(env, projectId, "t", {
        status: "processing",
      });
      await expect(
        env.asStranger.query(api.threadBoard.live, { conversationId }),
      ).rejects.toThrow("Unauthorized");
    });

    it("has nothing to say once the project is deleted", async () => {
      // The row is still on the screen in another tab.
      const env = setup();
      const projectId = await seedProject(env);
      const { conversationId } = await thread(env, projectId, "t", {
        status: "processing",
      });
      await env.asOwner.mutation(api.projects.remove, { id: projectId });
      for (const read of [api.threadBoard.live, api.threadBoard.runStat]) {
        expect(await env.asOwner.query(read, { conversationId })).toBeNull();
      }
    });

    it("is Thinking with nothing else to show", async () => {
      expect(await running({})).toBe("Thinking");
    });
  });

  it("keeps OWNER's rows in the right project", async () => {
    const env = setup();
    const a = await seedProject(env);
    const b = await seedProject(env);
    await seedConversation(env, a, { title: "in a" });
    await seedConversation(env, b, { title: "in b" });
    const rows = await board(env);
    expect(rows["in a"].projectId).toBe(a);
    expect(rows["in b"].projectId).toBe(b);
  });

  it("settles a failed thread until its next run", async () => {
    const env = setup();
    const projectId = await seedProject(env);
    const { conversationId } = await thread(
      env,
      projectId,
      "broke",
      { status: "failed" },
      { status: "failed", error: "boom" },
    );
    expect((await board(env)).broke).toMatchObject({
      state: "failed",
      settled: false,
      settleable: true,
    });

    await env.asOwner.mutation(api.conversations.setSettled, {
      id: conversationId,
      settled: true,
    });
    expect((await board(env)).broke).toMatchObject({
      state: "done",
      settled: true,
      settleable: false,
    });

    // A newer reply (the next run) un-settles it. Wait a tick so its
    // timestamp is strictly after the settle mark.
    await new Promise((resolve) => setTimeout(resolve, 5));
    await seedMessage(env, conversationId, projectId, {
      status: "failed",
      error: "again",
    });
    expect((await board(env)).broke).toMatchObject({
      state: "failed",
      settled: false,
    });

    await env.asOwner.mutation(api.conversations.setSettled, {
      id: conversationId,
      settled: true,
    });
    await env.asOwner.mutation(api.conversations.setSettled, {
      id: conversationId,
      settled: false,
    });
    expect((await board(env)).broke.state).toBe("failed");
  });

  it("does not let other users settle a thread", async () => {
    const env = setup();
    const projectId = await seedProject(env);
    const { conversationId } = await thread(env, projectId, "mine", {
      status: "failed",
    });
    await expect(
      env.asStranger.mutation(api.conversations.setSettled, {
        id: conversationId,
        settled: true,
      }),
    ).rejects.toThrow();
  });
});

describe("threadBoard.backgroundTasks", () => {
  it("lists running then queued commands of the project", async () => {
    const env = setup();
    const projectId = await seedProject(env);
    const { replyId } = await thread(env, projectId, "t", {}, {});
    const reply = { _id: replyId!, projectId };
    await seedCommand(env, reply, { command: "queued one", status: "queued" });
    await seedCommand(env, reply, {
      command: "running one",
      status: "running",
    });
    await seedCommand(env, reply, { command: "done", status: "completed" });
    const tasks = await env.asOwner.query(api.threadBoard.backgroundTasks, {
      projectId,
    });
    expect(tasks.map((task) => task.command)).toEqual([
      "running one",
      "queued one",
    ]);
  });

  it("refuses other users", async () => {
    const env = setup();
    const projectId = await seedProject(env);
    await expect(
      env.asStranger.query(api.threadBoard.backgroundTasks, { projectId }),
    ).rejects.toThrow("Unauthorized");
  });
});

describe("conversations.latestReply", () => {
  it("gives the newest reply's state and usage, never its text", async () => {
    const env = setup();
    const projectId = await seedProject(env);
    const { conversationId, replyId } = await thread(
      env,
      projectId,
      "t",
      { status: "processing" },
      { status: "processing", content: "Streaming so far" },
    );
    const latest = () =>
      env.asOwner.query(api.conversations.latestReply, { conversationId });
    expect(await latest()).toEqual({ _id: replyId, status: "processing" });
    // Just sent: the reply before the new message still counts.
    await seedMessage(env, conversationId, projectId, {
      role: "user",
      content: "And then?",
    });
    expect((await latest())?._id).toBe(replyId);
    await expect(
      env.asStranger.query(api.conversations.latestReply, { conversationId }),
    ).rejects.toThrow("Unauthorized");
  });
});
