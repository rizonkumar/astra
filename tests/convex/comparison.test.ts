import { expect, it } from "vitest";

import { api } from "../../convex/_generated/api";
import { seedProject } from "./seed";
import { setup } from "./setup";

it("links two tries at a task until one is deleted", async () => {
  const env = setup();
  const projectId = await seedProject(env);
  const start = (modelRef: string) =>
    env.asOwner.mutation(api.conversations.create, {
      projectId,
      title: "Task",
      comparison: { id: "11111111-2222", modelRef },
    });
  const first = await start("openai:gpt-5.4");
  const second = await start("anthropic:claude-sonnet-5-5");
  const compare = (conversationId: typeof first) =>
    env.asOwner.query(api.threadBoard.comparison, { conversationId });

  expect((await compare(second)).map(({ _id }) => _id)).toEqual([
    first,
    second,
  ]);
  const thread = await env.asOwner.query(api.conversations.getById, {
    id: first,
  });
  // Always on a branch, so the two can't overwrite each other.
  expect(thread).toMatchObject({ onBranch: true, modelRef: "openai:gpt-5.4" });
  await expect(
    env.asStranger.query(api.threadBoard.comparison, { conversationId: first }),
  ).rejects.toThrow();
  await expect(start("nonsense")).rejects.toThrow();

  await env.asOwner.mutation(api.conversations.remove, { id: first });
  expect(await compare(second)).toEqual([]);
});
