import type { Locator } from "@playwright/test";

import { api } from "../../convex/_generated/api";
import { expect, test } from "./helpers";

/** The Enter that picks a word in an input method, as each browser sends it. */
const COMPOSING = {
  Chrome: { isComposing: true, keyCode: 229 },
  // Safari ends the composition first and then sends its key.
  Safari: { isComposing: false, keyCode: 229 },
};

const pressEnter = (field: Locator, init: object) =>
  field.evaluate((element, init) => {
    element.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Enter",
        code: "Enter",
        bubbles: true,
        cancelable: true,
        ...init,
      }),
    );
  }, init);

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
  const composer = page.getByRole("combobox", {
    name: "Message the Flint agent",
  });
  await composer.fill("日本");
  await expect(
    page.getByRole("button", { name: "Send message" }),
  ).toBeEnabled();
  for (const init of Object.values(COMPOSING)) {
    await pressEnter(composer, init);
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
    await pressEnter(field, init);
    await page.waitForTimeout(500);
    await expect(field).toBeVisible();
  }
});
