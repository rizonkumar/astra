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
    dialog.getByRole("radiogroup", { name: "Color theme" }),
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
