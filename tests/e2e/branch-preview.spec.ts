import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { expect, internalKey, test, type Backend } from "./helpers";

/** Boots a real WebContainer and installs from npm, so it isn't run by default. */
test.describe("preview of a thread branch", () => {
  test.skip(
    process.env.E2E_PREVIEW !== "1",
    "Needs network access for npm install; set E2E_PREVIEW=1",
  );
  test.setTimeout(240_000);

  test.use({ actionTimeout: 15_000 });

  /** A thread with a run in progress that already changed the page. */
  const startThread = async ({ client, seedProject }: Backend) => {
    const key = internalKey();
    const projectId = await seedProject("vite-react", "branch-preview");
    const conversationId = await client.mutation(api.conversations.create, {
      projectId,
      title: "Branch thread",
      onBranch: true,
    });
    const started = await client.mutation(api.system.startExchange, {
      internalKey: key,
      conversationId,
      content: "Change the page",
      mode: "agent",
    });
    const branchId = started.branchId as Id<"branches">;
    const write = (from: string, to: string) =>
      client.mutation(api.system.updateFile, {
        internalKey: key,
        projectId,
        branchId,
        run: { messageId: started.assistantMessageId, runId: started.runId },
        path: "src/App.tsx",
        edits: [{ find: from, replace: to }],
      });
    await write("Hello from Vite + React", "First edit");
    const finish = () =>
      client.mutation(api.system.finishMessage, {
        internalKey: key,
        messageId: started.assistantMessageId,
        runId: started.runId,
        status: "completed",
        content: "Done.",
      });
    return { projectId, conversationId, branchId, write, finish };
  };

  test("runs next to main's and follows edits", async ({ page, backend }) => {
    const { projectId, write } = await startThread(backend);
    await page.goto(`/projects/${projectId}`);
    await page.getByRole("tab", { name: "Preview" }).click();
    const app = page.frameLocator('iframe[title="App preview"]');
    const title = app.getByRole("heading", { level: 1 });
    await expect(title).toHaveText("Hello from Vite + React", {
      timeout: 150_000,
    });

    const source = page.getByRole("button", { name: /^Preview of/ });
    await source.click();
    await page.getByRole("menuitemradio", { name: /^flint\// }).click();
    await expect(title).toHaveText("First edit", {
      timeout: 90_000,
    });
    if (process.env.SHOTS) {
      await page.screenshot({
        path: `${process.env.SHOTS}/branch-preview.png`,
      });
    }
    await write("First edit", "Second edit");
    await expect(title).toHaveText("Second edit", {
      timeout: 30_000,
    });

    // Main's own server kept running with main's files.
    await source.click();
    await page.getByRole("menuitemradio", { name: "main" }).click();
    await expect(title).toHaveText("Hello from Vite + React", {
      timeout: 30_000,
    });
  });

  test("is what the Agent layout shows until the branch closes", async ({
    page,
    backend,
  }) => {
    const { projectId, conversationId, branchId, finish } =
      await startThread(backend);
    const { client } = backend;
    const title = page
      .frameLocator('iframe[title="App preview"]')
      .getByRole("heading", { level: 1 });
    await page.goto(`/agent/${projectId}?thread=${conversationId}`);
    await page.getByRole("button", { name: "Toggle overview panel" }).click();
    await page.getByRole("tab", { name: "Preview" }).click();
    await page.getByRole("button", { name: "Start preview" }).click();
    await expect(title).toHaveText("First edit", {
      timeout: 150_000,
    });
    if (process.env.SHOTS) {
      await page.screenshot({ path: `${process.env.SHOTS}/agent-preview.png` });
    }

    // What the app asks for and stores is there without the Editor layout.
    await page.getByRole("button", { name: "Show preview tools" }).click();
    const tools = page.getByRole("region", { name: "Preview tools" });
    await tools.getByRole("tab", { name: "Network" }).click();
    await title.evaluate(async () => {
      localStorage.setItem("theme", "dark");
      await fetch("/package.json").then((response) => response.text());
    });
    await expect(
      tools.getByRole("list", { name: "Requests" }).getByRole("button"),
    ).toHaveCount(1);
    if (process.env.SHOTS) {
      await page.screenshot({ path: `${process.env.SHOTS}/agent-network.png` });
    }
    await tools.getByRole("tab", { name: "Storage" }).click();
    await expect(tools.getByRole("button", { name: /^theme/ })).toBeVisible();
    if (process.env.SHOTS) {
      await page.screenshot({ path: `${process.env.SHOTS}/agent-storage.png` });
    }

    // Once the branch is gone, the preview shows main.
    await finish();
    await client.mutation(api.branches.discard, { branchId });
    await expect(title).toHaveText("Hello from Vite + React", {
      timeout: 60_000,
    });
  });
});
