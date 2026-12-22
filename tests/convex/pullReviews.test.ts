import { beforeEach, describe, expect, it, vi } from "vitest";

import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { seedConversation, seedMessage, seedProject } from "./seed";
import { OWNER, setup, STRANGER } from "./setup";

const internalKey = "test-internal-key";

type Env = ReturnType<typeof setup>;

const reviewThread = async (env: Env) => {
  const projectId = await seedProject(env);
  const conversationId = await seedConversation(env, projectId, {
    review: { owner: "o", repo: "r", number: 7, url: "https://github.com" },
  });
  const ask = await seedMessage(env, conversationId, projectId, {
    role: "user",
    status: undefined,
  });
  const messageId = await seedMessage(env, conversationId, projectId, {
    status: "processing",
    runId: "run_1",
  });
  return { projectId, conversationId, ask, messageId };
};

const draft = (
  env: Env,
  messageId: Id<"messages">,
  line = 3,
  runId = "run_1",
) =>
  env.t.mutation(api.pullReviews.add, {
    internalKey,
    messageId,
    runId,
    path: "a.ts",
    line,
    body: "This can be null.",
    headSha: "sha",
    snippet: [{ type: "add", line, text: "a.b" }],
  });

const commentsOf = async (env: Env, conversationId: Id<"conversations">) => {
  const found = await env.asOwner.query(api.pullReviews.list, {
    conversationId,
  });
  return Object.values(found!.byMessage).flat();
};

describe("pullReviews", () => {
  beforeEach(() => vi.stubEnv("FLINT_CONVEX_INTERNAL_KEY", internalKey));

  it("keeps a repeated comment once and refuses a run that ended", async () => {
    const env = setup();
    const { conversationId, messageId } = await reviewThread(env);
    await draft(env, messageId);
    await draft(env, messageId);
    expect(await commentsOf(env, conversationId)).toHaveLength(1);
    await expect(draft(env, messageId, 4, "run_0")).rejects.toThrow(/stopped/);
    expect(
      await env.asStranger.query(api.pullReviews.list, { conversationId }),
    ).toBeNull();
  });

  it("hands each draft out to be posted once, to people who may edit", async () => {
    const env = setup();
    const { conversationId, messageId } = await reviewThread(env);
    await draft(env, messageId);
    const [comment] = await commentsOf(env, conversationId);
    const claim = (userId: string) =>
      env.t.mutation(api.pullReviews.claim, {
        internalKey,
        userId,
        conversationId,
        ids: [comment._id],
      });
    expect(await claim(STRANGER)).toBeNull();
    expect((await claim(OWNER))!.comments).toHaveLength(1);
    expect((await claim(OWNER))!.comments).toHaveLength(0);

    // GitHub refused: it is a draft again, and can be edited.
    const settle = (url: string | null) =>
      env.t.mutation(api.pullReviews.settle, {
        internalKey,
        ids: [comment._id],
        url,
      });
    await settle(null);
    await env.asOwner.mutation(api.pullReviews.edit, {
      id: comment._id,
      body: " Check for null. ",
    });
    expect((await claim(OWNER))!.comments[0].body).toBe("Check for null.");
    await settle("https://github.com/o/r/pull/7#review");
    expect((await claim(OWNER))!.comments).toHaveLength(0);
    await expect(
      env.asOwner.mutation(api.pullReviews.remove, { id: comment._id }),
    ).rejects.toThrow(/already posted/);
  });

  it("goes with its reply when the thread is rewound", async () => {
    const env = setup();
    const { conversationId, ask, messageId } = await reviewThread(env);
    await draft(env, messageId);
    await env.t.run((ctx) => ctx.db.patch(messageId, { status: "completed" }));
    await env.asOwner.mutation(api.conversations.rewindTo, { messageId: ask });
    expect(await commentsOf(env, conversationId)).toEqual([]);
  });

  it("only starts from a pull request on the owner's connected project", async () => {
    const env = setup();
    const projectId = await seedProject(env);
    const create = () =>
      env.asOwner.mutation(api.conversations.create, {
        projectId,
        title: "Review #7",
        reviewNumber: 7,
      });
    await expect(create()).rejects.toThrow(/isn't on GitHub/);
    await env.t.run((ctx) =>
      ctx.db.patch(projectId, {
        git: { owner: "o", repo: "r", branch: "main" },
      }),
    );
    const id = await create();
    expect((await env.t.run((ctx) => ctx.db.get(id)))?.review).toEqual({
      owner: "o",
      repo: "r",
      number: 7,
      url: "https://github.com/o/r/pull/7",
    });
  });
});
