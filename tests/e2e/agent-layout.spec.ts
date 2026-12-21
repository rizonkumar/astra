import { api } from "../../convex/_generated/api";
import { expect, test } from "./helpers";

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

  const composer = page.getByRole("combobox", {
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
    await page.getByRole("menuitem", { name: new RegExp(`^${item}`) }).click();
    await expect(page.getByRole("button", { name: label })).toBeVisible();
  }

  await composer.fill("hello");
  await expect(
    page.getByRole("button", { name: "Send message" }),
  ).toBeEnabled();
});
