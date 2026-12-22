import { expect, openDashboard, test } from "./helpers";
import { api } from "../../convex/_generated/api";

test("⌘K opens the command palette, filters and jumps to a project", async ({
  page,
  backend,
}) => {
  const projectId = await backend.seedProject("static", "palette");
  const project = await backend.client.query(api.projects.getById, {
    id: projectId,
  });
  const name = project!.name;

  await openDashboard(page);
  // The "Desktop Chrome" device reports Windows, so it is Ctrl on a Mac too.
  await page.keyboard.press("Control+k");

  const palette = page.getByRole("dialog", { name: "Command palette" });
  await expect(palette).toBeVisible();
  const suggestions = palette.getByRole("listbox", { name: "Suggestions" });
  await expect(
    suggestions.getByRole("option", { name: /^New project/ }),
  ).toBeVisible();
  await expect(
    suggestions.getByRole("option", { name: /^Open local folder/ }),
  ).toBeVisible();

  await palette.getByRole("combobox").fill(name);
  await expect(suggestions.getByRole("option")).toHaveCount(1);
  await expect(
    suggestions.getByRole("option", { name: new RegExp(`^${name}`) }),
  ).toBeVisible();

  await page.keyboard.press("Enter");
  await page.waitForURL(new RegExp(`/(projects|agent)/${projectId}`));
});

test("Esc closes the command palette", async ({ page }) => {
  await openDashboard(page);
  await page.getByRole("button", { name: /^Search projects/ }).click();
  const palette = page.getByRole("dialog", { name: "Command palette" });
  await expect(palette).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(palette).toBeHidden();
});
