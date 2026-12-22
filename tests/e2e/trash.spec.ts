import { api } from "../../convex/_generated/api";
import { expect, test } from "./helpers";

test("deleted projects can be undone, restored or removed for good", async ({
  page,
  backend,
}) => {
  const projectId = await backend.seedProject("vite-react", "trash");
  const project = await backend.client.query(api.projects.getById, {
    id: projectId,
  });
  const shoot = async (name: string) => {
    if (!process.env.SHOTS) return;
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
  };
  await page.goto("/projects");
  const card = page.getByRole("link", { name: project!.name, exact: true });
  const remove = async () => {
    await card.hover();
    await page
      .getByRole("listitem")
      .filter({ has: card })
      .getByRole("button", { name: /actions|more/i })
      .click();
    await page.getByRole("menuitem", { name: /Delete/ }).click();
    await shoot("trash-confirm");
    await page.getByRole("button", { name: "Delete project" }).click();
    await expect(card).toHaveCount(0);
  };

  await remove();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(card).toBeVisible();

  await remove();
  await page.getByRole("button", { name: /^Recently deleted/ }).click();
  const dialog = page.getByRole("dialog", { name: "Recently deleted" });
  const row = dialog.getByRole("listitem").filter({ hasText: project!.name });
  await expect(row).toContainText("30 days left");
  await shoot("trash-list");
  await page.setViewportSize({ width: 375, height: 720 });
  await shoot("trash-list-375");
  await page.setViewportSize({ width: 1280, height: 720 });
  await row.getByRole("button", { name: "Restore" }).click();
  await expect(row).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(card).toBeVisible();

  await remove();
  await page.getByRole("button", { name: /^Recently deleted/ }).click();
  await row.getByRole("button", { name: /for good/ }).click();
  await page.getByRole("button", { name: "Delete for good" }).click();
  await expect(row).toHaveCount(0);
});
