import { expect, openDashboard, test } from "./helpers";

test("model picker opens and filters by search", async ({ page }) => {
  await openDashboard(page);
  // The "Getting started" card has a picker too, until it is dismissed.
  const trigger = page
    .getByRole("region", { name: "What are we building?" })
    .getByRole("combobox", { name: /^Chat model:/ });
  const before = await trigger.getAttribute("aria-label");
  await trigger.click();

  const search = page.getByRole("combobox", { name: "Search models" });
  await expect(search).toBeVisible();
  const options = page
    .getByRole("listbox", { name: "Suggestions" })
    .getByRole("option");

  // The picker can open on Favorites (empty for a fresh user), and providers
  // show once /api/models answers (Ollama discovery can lag under load).
  const provider = page
    .getByRole("navigation", { name: "Providers" })
    .getByRole("button", { name: /^(?!Favorites$|Connect providers$)/ })
    .first();
  await expect(async () => {
    if (!(await search.isVisible())) await trigger.click();
    // With a single provider there is no rail to pick from.
    if (await provider.isVisible()) await provider.click({ timeout: 2_000 });
    await expect(options.first()).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 45_000 });
  const total = await options.count();

  // Search for the first listed model by the start of its name.
  const firstName = (await options.first().innerText())
    .trim()
    .split(/[\s·:]/)[0];
  await search.fill(firstName);
  await expect(options.first()).toContainText(firstName);
  expect(await options.count()).toBeLessThanOrEqual(total);
  for (const text of await options.allInnerTexts()) {
    expect(text.toLowerCase()).toContain(firstName.toLowerCase());
  }

  await search.fill("no-model-is-called-this-zzz");
  await expect(options).toHaveCount(0);

  // Esc closes without changing the model.
  await page.keyboard.press("Escape");
  await expect(search).toBeHidden();
  await expect(trigger).toHaveAttribute("aria-label", before!);
});
