import type { Locator } from "@playwright/test";

import { api } from "../../convex/_generated/api";
import { expect, offerAllModels, test } from "./helpers";

/** A key that belongs to an input method, as each browser sends it. */
const COMPOSING = {
  Chrome: { isComposing: true, keyCode: 229 },
  // Safari ends the composition first and then sends its key.
  Safari: { isComposing: false, keyCode: 229 },
};

const press = (field: Locator, key: "Enter" | "Escape", init: object) =>
  field.evaluate(
    (element, [key, init]) => {
      element.dispatchEvent(
        new KeyboardEvent("keydown", {
          key,
          code: key,
          bubbles: true,
          cancelable: true,
          ...init,
        }),
      );
    },
    [key, init] as const,
  );

/** Escape that only cancels a word leaves the field and its text alone. */
const survivesEscape = async (field: Locator) => {
  await field.fill("日本");
  for (const init of Object.values(COMPOSING)) {
    await press(field, "Escape", init);
    await field.page().waitForTimeout(300);
    await expect(field).toHaveValue("日本", { timeout: 1_000 });
  }
};

test("Enter that picks a word of an input method doesn't send or save", async ({
  page,
  backend,
}) => {
  const projectId = await backend.seedProject("static", "ime");
  const title = `E2E thread ${Date.now()}`;
  const threadId = await backend.client.mutation(api.conversations.create, {
    projectId,
    title,
  });
  // Nothing may reach a model: a send is counted and refused.
  let sends = 0;
  await page.route("**/api/messages", async (route) => {
    sends += 1;
    await route.fulfill({ status: 400, json: { error: "Refused" } });
  });

  await page.goto(`/agent/${projectId}?thread=${threadId}`);
  const composer = page.getByRole("textbox", {
    name: "Message the Flint agent",
  });
  await composer.fill("日本");
  await expect(
    page.getByRole("button", { name: "Send message" }),
  ).toBeEnabled();
  for (const init of Object.values(COMPOSING)) {
    await press(composer, "Enter", init);
    await page.waitForTimeout(500);
  }
  expect(sends).toBe(0);

  const row = page
    .getByRole("complementary", { name: "Sidebar" })
    .getByRole("link", { name: new RegExp(title) });
  await row.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Rename" }).click();
  const field = page.getByRole("textbox", { name: "Thread title" });
  await field.fill("日本");
  for (const init of Object.values(COMPOSING)) {
    await press(field, "Enter", init);
    await page.waitForTimeout(500);
    await expect(field).toBeVisible();
  }
});

test("Escape that cancels a word of an input method keeps searches and settings forms open", async ({
  page,
  backend,
}) => {
  page.setDefaultTimeout(10_000);
  const projectId = await backend.seedProject("static", "ime-escape");
  await page.goto(`/agent/${projectId}`);
  const sidebar = page.getByRole("complementary", { name: "Sidebar" });
  await sidebar.getByRole("button", { name: /^Search/ }).click();
  const threads = sidebar.getByRole("searchbox", { name: "Search threads" });
  await survivesEscape(threads);
  await threads.press("Escape");
  await expect(threads).toBeHidden();

  await page.keyboard.press("Control+Comma");
  const dialog = page.getByRole("dialog", { name: "Settings" });
  const sections = dialog.getByRole("navigation", {
    name: "Settings sections",
  });
  const search = dialog.getByRole("searchbox", { name: "Search settings" });
  await survivesEscape(search);
  await search.press("Escape");
  await expect(search).toHaveValue("");

  await sections.getByRole("button", { name: /shortcuts/i }).click();
  const keys = dialog.getByRole("searchbox", {
    name: "Search shortcuts by command or key",
  });
  await survivesEscape(keys);
  await keys.press("Escape");
  await expect(keys).toHaveValue("");

  // Each form asks before it drops what was typed.
  const discard = page.getByRole("alertdialog", {
    name: "Discard your changes?",
  });
  const leavesAfterAsking = async (field: Locator) => {
    await field.press("Escape");
    await discard.getByRole("button", { name: "Keep editing" }).click();
    await expect(field).toHaveValue("日本");
    await field.press("Escape");
    await discard.getByRole("button", { name: "Discard changes" }).click();
    await expect(field).toBeHidden();
  };
  await sections.getByRole("button", { name: "Agent", exact: true }).click();
  await dialog.getByRole("button", { name: "New skill" }).click();
  const skill = dialog.getByRole("textbox", { name: "Description" });
  await survivesEscape(skill);
  await leavesAfterAsking(skill);

  await dialog.getByRole("button", { name: "Slack", exact: true }).click();
  const webhook = dialog.getByLabel("Slack webhook address");
  await survivesEscape(webhook);
  await leavesAfterAsking(webhook);

  await sections.getByRole("button", { name: "MCP servers" }).click();
  // Presets while there are no servers yet, else one button.
  await dialog
    .getByRole("button", { name: /^(Custom|Add server)$/ })
    .first()
    .click();
  const server = dialog
    .getByRole("form", { name: "Add an MCP server" })
    .getByRole("textbox", { name: "Name", exact: true });
  await survivesEscape(server);
  await leavesAfterAsking(server);
});

test("Escape that cancels a word of an input method keeps the editor's fields", async ({
  page,
  backend,
}) => {
  page.setDefaultTimeout(10_000);
  await offerAllModels(page);
  // Nothing may reach a model.
  await page.route(/\/api\/(suggestion|quick-edit)/, (route) => route.abort());
  const projectId = await backend.seedProject("static", "ime-editor");
  await page.goto(`/projects/${projectId}`);
  await page
    .getByRole("tree", { name: "Project files" })
    .getByRole("treeitem", { name: "script.js" })
    .click();
  await page
    .getByRole("textbox", { name: "Editor: script.js" })
    .getByText("documentElement")
    .dblclick();
  await page.getByRole("button", { name: "Edit with AI" }).click();
  const instruction = page.getByRole("textbox", {
    name: "Quick edit instruction",
  });
  await survivesEscape(instruction);
  await instruction.press("Escape");
  await expect(instruction).toBeHidden();

  await page.getByRole("tab", { name: "Preview" }).click();
  const address = page.getByRole("textbox", { name: "Preview address" });
  // The packages are installed before there is an address.
  await address.waitFor({ timeout: 40_000 });
  await survivesEscape(address);
  await address.press("Escape");
  await expect(address).toHaveValue("/");
});
