import { expect, openDashboard, test } from "./helpers";

test("settings dialog switches sections and closes on Esc", async ({
  page,
}) => {
  await openDashboard(page);
  await page
    .getByRole("banner")
    .getByRole("button", { name: "Settings" })
    .click();

  const dialog = page.getByRole("dialog", { name: "Settings" });
  await expect(dialog).toBeVisible();
  const sections = dialog.getByRole("navigation", {
    name: "Settings sections",
  });
  const breadcrumb = dialog.getByRole("navigation", { name: "Breadcrumb" });

  await sections
    .getByRole("button", { name: "Appearance", exact: true })
    .click();
  await expect(breadcrumb).toContainText("Appearance");
  await expect(
    dialog.getByRole("radiogroup", { name: "Colour theme" }),
  ).toBeVisible();

  await sections.getByRole("button", { name: "Editor", exact: true }).click();
  await expect(breadcrumb).toContainText("Editor");

  await sections
    .getByRole("button", { name: "Providers", exact: true })
    .click();
  await expect(breadcrumb).toContainText("Providers");
  await expect(
    dialog.getByRole("navigation", { name: "Providers" }),
  ).toBeVisible();

  // Esc first clears a non-empty search, then closes the dialog.
  const search = dialog.getByRole("searchbox", { name: "Search settings" });
  await search.fill("theme");
  await search.press("Escape");
  await expect(search).toHaveValue("");
  await expect(dialog).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
});

test("on a phone, a link to a section opens it and Settings opens the list", async ({
  page,
}) => {
  page.setDefaultTimeout(8_000);
  await page.setViewportSize({ width: 375, height: 800 });
  await openDashboard(page);
  const dialog = page.getByRole("dialog", { name: "Settings" });

  await page.getByRole("button", { name: /^Account:/ }).click();
  await page.getByRole("menuitem", { name: "Usage and cost" }).click();
  await expect(dialog.getByRole("heading", { name: "Usage" })).toBeVisible();

  // Back shows the list, and so does opening Settings without a section.
  await dialog.getByRole("button", { name: "Settings", exact: true }).click();
  await expect(dialog.getByRole("searchbox")).toBeVisible();
  await dialog.getByRole("button", { name: "Agent", exact: true }).click();
  await expect(dialog.getByRole("heading", { name: "Agent" })).toBeVisible();
  await dialog.getByRole("button", { name: "Close settings" }).click();
  await expect(dialog).toBeHidden();
  await page.getByRole("button", { name: "Settings" }).first().click();
  await expect(dialog.getByRole("searchbox")).toBeVisible();
});
