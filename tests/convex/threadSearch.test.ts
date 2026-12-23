import { describe, expect, it } from "vitest";

import { api } from "../../convex/_generated/api";
import { searchSnippet } from "../../convex/lib/searchSnippet";
import { seedConversation, seedMessage, seedProject } from "./seed";
import { setup, STRANGER } from "./setup";

type Env = ReturnType<typeof setup>;

const say = async (
  env: Env,
  projectId: Awaited<ReturnType<typeof seedProject>>,
  title: string,
  content: string,
  thread: Parameters<typeof seedConversation>[2] = {},
) => {
  const conversationId = await seedConversation(env, projectId, {
    title,
    ...thread,
  });
  await seedMessage(env, conversationId, projectId, { content });
  return conversationId;
};

const titles = async (as: Env["asOwner"], query: string) =>
  (await as.query(api.threadSearch.messages, { query })).results.map(
    (result) => result.title,
  );

describe("threadSearch.messages", () => {
  it("finds what was said, once per thread, with a snippet", async () => {
    const env = setup();
    const projectId = await seedProject(env);
    const id = await say(env, projectId, "Login", "Fix the zebra redirect");
    await seedMessage(env, id, projectId, { content: "zebra done" });

    const { results, partial } = await env.asOwner.query(
      api.threadSearch.messages,
      { query: "zebra" },
    );
    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({
      conversationId: id,
      projectName: "Test project",
    });
    expect(results[0].snippet.ranges.length).toBeGreaterThan(0);
    expect(partial).toBe(false);
  });

  it("never returns someone else's project", async () => {
    const env = setup();
    const projectId = await seedProject(env);
    await say(env, projectId, "Private", "the zebra secret");
    expect(await titles(env.asStranger, "zebra")).toEqual([]);
    expect(
      (await env.t.query(api.threadSearch.messages, { query: "zebra" }))
        .results,
    ).toEqual([]);
  });

  it("includes a shared project's threads for its members only", async () => {
    const env = setup();
    const projectId = await seedProject(env);
    await say(env, projectId, "Shared", "a zebra plan");
    const membership = await env.t.run((ctx) =>
      ctx.db.insert("projectMembers", {
        projectId,
        userId: STRANGER,
        role: "viewer",
        name: "Stranger",
      }),
    );
    expect(await titles(env.asStranger, "zebra")).toEqual(["Shared"]);
    await env.t.run((ctx) => ctx.db.delete(membership));
    expect(await titles(env.asStranger, "zebra")).toEqual([]);
  });

  it("leaves out deleted threads and projects", async () => {
    const env = setup();
    const projectId = await seedProject(env);
    await say(env, projectId, "Kept", "zebra one");
    await say(env, projectId, "Binned", "zebra two", {
      deletedAt: Date.now(),
    });
    expect(await titles(env.asOwner, "zebra")).toEqual(["Kept"]);
    await env.t.run((ctx) =>
      ctx.db.patch(projectId, { deletedAt: Date.now() }),
    );
    expect(await titles(env.asOwner, "zebra")).toEqual([]);
  });

  it("asks for at least two characters", async () => {
    const env = setup();
    const projectId = await seedProject(env);
    await say(env, projectId, "Short", "z");
    expect(await titles(env.asOwner, "z")).toEqual([]);
  });
});

describe("searchSnippet", () => {
  it("cuts around the first match and marks every one", () => {
    const content = `${"x ".repeat(80)}Zebra crossing near the zebra\n\nend`;
    const { text, ranges } = searchSnippet(content, "zebra");
    expect(text.startsWith("…")).toBe(true);
    expect(ranges.map(([from, to]) => text.slice(from, to))).toEqual([
      "Zebra",
      "zebra",
    ]);
  });

  it("reads as text, without Markdown's marks", () => {
    const { text, ranges } = searchSnippet(
      "Done.\n\n### What changed\n\n- **Counter** in `src/counter.tsx`\n\n```tsx\nconst a = 1;\n```\n\n| A | B |\n| --- | --- |",
      "counter",
    );
    expect(text).toBe(
      "Done. What changed Counter in src/counter.tsx const a = 1; | A | B |",
    );
    expect(ranges.map(([from, to]) => text.slice(from, to))).toEqual([
      "Counter",
      "counter",
    ]);
  });

  it("shows the start when the words aren't found as written", () => {
    expect(searchSnippet("hello world", "absent")).toEqual({
      text: "hello world",
      ranges: [],
    });
  });
});
