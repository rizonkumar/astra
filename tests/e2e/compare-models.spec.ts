import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { expect, internalKey, offerAllModels, test } from "./helpers";

test("gives a task to two models, compares them and keeps one", async ({
  page,
  backend,
}) => {
  const { client } = backend;
  const key = internalKey();
  const projectId = await backend.seedProject("static", "compare");
  const shoot = async (name: string) => {
    if (!process.env.SHOTS) return;
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
  };

  // Stands in for the server and the agent: each run writes its own page.
  const models: string[] = [];
  await page.route("**/api/messages", async (route) => {
    const body = route.request().postDataJSON() as {
      conversationId: Id<"conversations">;
      message: string;
      modelRef: string;
    };
    models.push(body.modelRef);
    const nth = models.length;
    const started = await client.mutation(api.system.startExchange, {
      internalKey: key,
      conversationId: body.conversationId,
      content: body.message,
      mode: "agent",
    });
    const run = {
      messageId: started.assistantMessageId,
      runId: started.runId,
    };
    const write = (path: string, content: string) =>
      client.mutation(api.system.createFile, {
        internalKey: key,
        projectId,
        branchId: started.branchId as Id<"branches">,
        run,
        path,
        content,
      });
    await write("greeting.txt", `Hello from try ${nth}\n`);
    if (nth === 2) await write("extra.txt", "Only here\n");
    await client.mutation(api.system.finishMessage, {
      internalKey: key,
      ...run,
      status: "completed",
      content: `Added a greeting (try ${nth}).`,
      usage: { inputTokens: 1200 * nth, outputTokens: 300, costUsd: 0.02 },
    });
    await route.fulfill({ json: { messageId: started.assistantMessageId } });
  });

  await offerAllModels(page);
  await page.goto(`/agent/${projectId}`);
  await page.getByRole("button", { name: "Compare models" }).click();
  await shoot("compare-pick");
  const provider = page
    .getByRole("navigation", { name: "Providers" })
    .getByRole("button", { name: /Anthropic|Claude/ });
  await provider.click();
  await page.getByRole("option").first().click();
  await expect(page.getByRole("group", { name: "Second model" })).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Two new branches" }),
  ).toBeDisabled();
  await shoot("compare-new");
  await page
    .getByRole("combobox", { name: "Message the Flint agent" })
    .fill("Add a greeting");
  await page.getByRole("button", { name: "Send message" }).click();

  const tries = page.getByRole("navigation", { name: "Tries at this task" });
  await expect(tries.getByRole("link")).toHaveCount(2);
  expect(models).toHaveLength(2);
  await expect(page.getByText("Added a greeting (try 1).")).toBeVisible();
  await tries.getByRole("link").nth(1).click();
  await expect(page.getByText("Added a greeting (try 2).")).toBeVisible();
  await shoot("compare-bar");

  await page.getByRole("button", { name: "Compare", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Compare" });
  await expect(dialog.getByRole("button", { name: /greeting/ })).toBeVisible();
  await dialog.getByRole("button", { name: /greeting/ }).click();
  await expect(dialog).toContainText("Hello from try 1");
  await expect(dialog).toContainText("Hello from try 2");
  await expect(dialog).toContainText("Not changed");
  await shoot("compare-dialog");
  await page.setViewportSize({ width: 375, height: 720 });
  await shoot("compare-dialog-375");
  await page.setViewportSize({ width: 1280, height: 720 });

  await dialog.getByRole("button", { name: "Keep this one" }).nth(1).click();
  await expect(tries).toHaveCount(0);
  await expect(page.getByText("Added a greeting (try 2).")).toBeVisible();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(tries.getByRole("link")).toHaveCount(2);
});
