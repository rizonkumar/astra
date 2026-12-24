import type { Page } from "@playwright/test";

import { expect, openDashboard, test } from "./helpers";

/** The page's resolved color scheme: "dark" or "light". */
const scheme = (page: Page) =>
  page.evaluate(() =>
    getComputedStyle(document.documentElement).colorScheme.includes("dark")
      ? "dark"
      : "light",
  );

const expectScheme = async (page: Page, value: "dark" | "light") => {
  await expect.poll(() => scheme(page)).toBe(value);
  if (value === "dark")
    await expect(page.locator("html")).toHaveClass(/\bdark\b/);
  else await expect(page.locator("html")).not.toHaveClass(/\bdark\b/);
};

test("theme switches to light and dark from Settings", async ({ page }) => {
  await openDashboard(page);
  await page
    .getByRole("banner")
    .getByRole("button", { name: "Settings" })
    .click();
  const dialog = page.getByRole("dialog", { name: "Settings" });
  await dialog
    .getByRole("navigation", { name: "Settings sections" })
    .getByRole("button", { name: "Appearance", exact: true })
    .click();
  const themes = dialog.getByRole("radiogroup", { name: "Colour theme" });
  const light = themes.getByRole("radio", { name: /^(Flint )?Light$/ });
  const dark = themes.getByRole("radio", { name: /^(Flint )?Dark$/ });

  await light.click();
  await expect(light).toBeChecked();
  await expectScheme(page, "light");

  await dark.click();
  await expect(dark).toBeChecked();
  await expectScheme(page, "dark");
});

test("header toggle flips the theme and it survives a reload", async ({
  page,
}) => {
  await openDashboard(page);
  const toggle = page
    .getByRole("banner")
    .getByRole("button", { name: /^Toggle .*theme/ });
  const start = await scheme(page);
  const other = start === "dark" ? "light" : "dark";

  await toggle.click();
  await expectScheme(page, other);
  await page.reload();
  await expectScheme(page, other);

  await toggle.click();
  await expectScheme(page, start);
});
