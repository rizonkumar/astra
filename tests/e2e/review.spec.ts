import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import type { PullFeedback } from "../../src/features/branches/lib/pull-feedback";
import { expect, internalKey, offerAllModels, test } from "./helpers";

const FEEDBACK: PullFeedback = {
  state: "open",
  checks: [
    {
      id: "check-1",
      name: "Unit tests",
      state: "failed",
      url: "https://github.com/acme/app/runs/1",
      summary: "2 of 40 tests failed",
      jobId: 1,
    },
    {
      id: "check-2",
      name: "Lint",
      state: "passed",
      url: null,
      summary: null,
      jobId: null,
    },
  ],
  comments: [
    {
      id: "comment-1",
      author: "ann",
      body: "Say what the app is for here.",
      url: "https://github.com/acme/app/pull/7#1",
      path: "src/App.tsx",
      line: 9,
      replies: [],
      trusted: true,
    },
  ],
};

/** GitHub and the model are stubbed; everything between them is real. */
test("comments on the diff and a pull request's failures go to the agent", async ({
  page,
  backend: { client, seedProject },
}) => {
  const key = internalKey();
  const projectId = await seedProject("vite-react", "review");
  const conversationId = await client.mutation(api.conversations.create, {
    projectId,
    title: "Reviewed thread",
    onBranch: true,
  });
  const started = await client.mutation(api.system.startExchange, {
    internalKey: key,
    conversationId,
    content: "Change the page",
    mode: "agent",
  });
  const branchId = started.branchId as Id<"branches">;
  const run = { messageId: started.assistantMessageId, runId: started.runId };
  await client.mutation(api.system.updateFile, {
    internalKey: key,
    projectId,
    branchId,
    run,
    path: "src/App.tsx",
    edits: [{ find: "Hello from Vite + React", replace: "A new heading" }],
  });
  await client.mutation(api.system.finishMessage, {
    internalKey: key,
    ...run,
    status: "completed",
    content: "Done.",
  });
  await client.mutation(api.branches.setPullRequest, {
    internalKey: key,
    branchId,
    pr: {
      number: 7,
      url: "https://github.com/acme/app/pull/7",
      state: "open",
      headSha: "0".repeat(40),
      pushedAt: 1,
      updatedAt: Date.now(),
    },
  });

  await offerAllModels(page);
  await page.route("**/api/branches/pull-request", (route) =>
    route.fulfill({ json: {} }),
  );
  await page.route("**/api/branches/pull-request/feedback*", (route) =>
    route.fulfill({
      json:
        route.request().method() === "POST"
          ? { prompt: `Fix ${route.request().postDataJSON().ids.join(", ")}` }
          : FEEDBACK,
    }),
  );
  const sent: string[] = [];
  await page.route("**/api/messages", (route) => {
    sent.push(route.request().postDataJSON().message);
    return route.fulfill({ json: { conversationId } });
  });
  const shoot = async (name: string) => {
    if (!process.env.SHOTS) return;
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
  };

  await page.goto(
    `/agent/${projectId}?thread=${conversationId}&run=${run.messageId}`,
  );
  const pull = page.getByRole("region", { name: "Pull request" });
  await expect(pull).toContainText("1 failed · 1 passed · 1 comment");
  await expect(pull).toContainText("Changes not pushed yet");
  await shoot("review-pull");
  await pull.getByRole("checkbox", { name: "Fix: Unit tests" }).click();
  await pull.getByRole("button", { name: "Fix with agent" }).click();
  await expect.poll(() => sent).toEqual(["Fix comment-1"]);

  // A comment on the changed line, edited once, then sent.
  const diff = page.getByRole("region", { name: "Diff of src/App.tsx" });
  if (!(await diff.isVisible())) {
    await page
      .getByRole("button", { name: /App\.tsx/ })
      .first()
      .click();
  }
  await diff.getByText("A new heading").hover();
  await diff
    .getByRole("button", { name: /^Comment on line/ })
    .last()
    .click();
  const field = diff.getByRole("textbox", { name: /^Comment on line/ });
  await field.fill("Shorter");
  await shoot("review-writing");
  await page.keyboard.press("ControlOrMeta+Enter");
  await diff.getByRole("button", { name: /^Edit comment/ }).click();
  await field.fill("Make it shorter");
  await field.press("ControlOrMeta+Enter");
  const bar = page.getByRole("region", { name: "Your comments" });
  await expect(bar).toContainText("1 comment");
  await shoot("review-comment");
  await page.setViewportSize({ width: 375, height: 720 });
  await shoot("review-comment-375");
  await page.setViewportSize({ width: 1280, height: 720 });
  await bar.getByRole("button", { name: "Send to agent" }).click();
  await expect(bar).toHaveCount(0);
  expect(sent[1]).toContain("src/App.tsx");
  expect(sent[1]).toContain("Make it shorter");
});
