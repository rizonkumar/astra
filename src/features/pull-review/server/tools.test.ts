import { beforeEach, describe, expect, it, vi } from "vitest";

import { parseToolInput } from "@/features/conversations/inngest/tool-kit";

const mutation = vi.hoisted(() => vi.fn());
const readPull = vi.hoisted(() => vi.fn());
vi.mock("@/lib/convex-server", () => ({ convex: { mutation } }));
vi.mock("./pull", () => ({ readPull, readPullFile: vi.fn() }));

import { pullTools } from "./tools";

const ctx = {
  internalKey: "key",
  projectId: "p" as never,
  messageId: "m" as never,
  runId: "run",
  mode: "ask" as const,
  userId: "user_1",
  pull: { owner: "o", repo: "r", number: 7 },
};

const run = (name: string, input: unknown) => {
  const tool = pullTools[name];
  const parsed = parseToolInput(tool.inputSchema, input, name);
  if (!parsed.success) throw parsed.error;
  return tool.run(parsed.data, ctx);
};

const file = (path: string, patch: string | null) => ({
  path,
  status: "modified",
  added: 1,
  removed: 1,
  patch,
});

describe("pull request tools", () => {
  beforeEach(() => {
    mutation.mockReset();
    readPull.mockResolvedValue({
      title: "Fix it",
      description: "",
      author: "octocat",
      base: "main",
      headSha: "sha",
      truncated: false,
      files: [
        file("a.ts", "@@ -4,2 +4,2 @@\n same\n-old\n+new"),
        file("logo.png", null),
        file("big.ts", `@@ -1 +1 @@\n+${"x".repeat(30_000)}`),
        file("big2.ts", `@@ -1 +1 @@\n+${"x".repeat(30_000)}`),
        file("big3.ts", `@@ -1 +1 @@\n+${"x".repeat(30_000)}`),
      ],
    });
  });

  it("numbers the diff and says what was left out", async () => {
    const { output } = await run("readPullRequest", {});
    expect(output).toContain("    5 + new");
    expect(output).toContain("logo.png (modified, +1 -1, no diff");
    expect(output).toMatch(/left out for length\..*big3\.ts/);
  });

  it("drafts a comment on a line of the diff", async () => {
    await run("commentOnPull", { path: "a.ts", line: 5, body: "Wrong." });
    expect(mutation.mock.calls[0][1]).toMatchObject({
      path: "a.ts",
      line: 5,
      headSha: "sha",
      snippet: [{ text: "same" }, { text: "old" }, { text: "new" }],
    });
  });

  it("tells the model which lines take comments", async () => {
    await expect(
      run("commentOnPull", { path: "a.ts", line: 40, body: "Wrong." }),
    ).rejects.toThrow(/Lines that take comments: 4-5/);
    await expect(
      run("commentOnPull", { path: "logo.png", line: 1, body: "Wrong." }),
    ).rejects.toThrow(/no diff/);
    expect(mutation).not.toHaveBeenCalled();
  });
});
