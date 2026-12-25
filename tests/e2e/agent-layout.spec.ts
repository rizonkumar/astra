import { api } from "../../convex/_generated/api";
import { expect, internalKey, test } from "./helpers";

test("Agent layout: open a thread, composer and mode switch", async ({
  page,
  backend,
}) => {
  const projectId = await backend.seedProject("static", "agent");
  const title = `E2E thread ${Date.now()}`;
  const threadId = await backend.client.mutation(api.conversations.create, {
    projectId,
    title,
  });

  await page.goto(`/agent/${projectId}`);
  await expect(
    page.getByRole("radiogroup", { name: "Layout" }).getByRole("radio", {
      name: "Agent",
    }),
  ).toBeChecked();

  await page
    .getByRole("complementary", { name: "Sidebar" })
    .getByRole("link", { name: new RegExp(title) })
    .click();
  await page.waitForURL(new RegExp(`thread=${threadId}`));

  const composer = page.getByRole("textbox", {
    name: "Message the Flint agent",
  });
  await expect(composer).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Send message" }),
  ).toBeDisabled();

  const modes = [
    ["Ask", "Mode: Ask"],
    ["Plan", "Mode: Plan"],
    ["Agent", "Mode: Agent"],
  ] as const;
  for (const [item, label] of modes) {
    await page.getByRole("button", { name: /^Mode:/ }).click();
    await page
      .getByRole("menuitemradio", { name: new RegExp(`^${item}`) })
      .click();
    await expect(page.getByRole("button", { name: label })).toBeVisible();
  }

  await composer.fill("hello");
  await expect(
    page.getByRole("button", { name: "Send message" }),
  ).toBeEnabled();
});

test("Agent layout: a dragged Overview is as wide after a reload", async ({
  page,
  backend,
}) => {
  const projectId = await backend.seedProject("static", "agent");
  const threadId = await backend.client.mutation(api.conversations.create, {
    projectId,
    title: `E2E thread ${Date.now()}`,
  });
  await page.goto(`/agent/${projectId}?thread=${threadId}`);
  await page.getByRole("button", { name: "Toggle overview panel" }).click();

  const edge = page.getByRole("separator", { name: "Resize the Overview" });
  await edge.focus();
  await page.keyboard.press("Home");
  await expect(edge).toHaveAttribute("aria-valuenow", "320");
  await page.keyboard.press("ArrowLeft");
  await expect(edge).toHaveAttribute("aria-valuenow", "336");

  await page.reload();
  await expect(edge).toHaveAttribute("aria-valuenow", "336");
});

test("Agent layout: selected text in a reply is quoted in the message box", async ({
  page,
  backend,
}) => {
  const projectId = await backend.seedProject("static", "quote");
  const threadId = await backend.client.mutation(api.conversations.create, {
    projectId,
    title: "Quote",
  });
  const key = internalKey();
  const run = await backend.client.mutation(api.system.startExchange, {
    internalKey: key,
    conversationId: threadId,
    content: "How are notes sorted?",
    mode: "ask",
  });
  await backend.client.mutation(api.system.finishMessage, {
    internalKey: key,
    messageId: run.assistantMessageId,
    runId: run.runId,
    status: "completed",
    content: "Newest first.",
  });

  await page.goto(`/agent/${projectId}?thread=${threadId}`);
  const composer = page.getByRole("textbox", {
    name: "Message the Flint agent",
  });
  await composer.fill("Why?");
  await page
    .getByRole("article", { name: "Flint reply" })
    .getByText("Newest first.")
    .click({ clickCount: 3 });
  const quote = page.getByRole("button", { name: "Quote", exact: true });
  await quote.click();
  await expect(composer).toHaveValue("Why?\n\n> Newest first.\n\n");
  await expect(composer).toBeFocused();
  await expect(quote).toBeHidden();
});
