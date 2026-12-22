import { api } from "../../convex/_generated/api";
import { expect, test } from "./helpers";

test("schedules a task, changes it and runs it now", async ({
  page,
  backend,
}) => {
  const projectId = await backend.seedProject("static", "schedule");
  const shoot = async (name: string) => {
    if (!process.env.SHOTS) return;
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
  };
  await page.goto(`/projects/${projectId}`);
  await page.getByRole("button", { name: "Project menu" }).click();
  await page.getByRole("menuitem", { name: "Scheduled tasks…" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Look for bugs");
  await shoot("schedules-empty");

  await dialog.getByRole("button", { name: /Update dependencies/ }).click();
  await expect(
    dialog.getByRole("switch", { name: "Open a pull request" }),
  ).toBeDisabled();
  await dialog.getByLabel("Time").fill("07:30");
  await shoot("schedules-form");
  await dialog.getByRole("button", { name: "Add schedule" }).click();
  await expect(dialog).toContainText(/Mondays at 7:30/);
  await expect(dialog).toContainText(/Next in/);

  await dialog.getByRole("button", { name: /^Options for/ }).click();
  await page.getByRole("menuitem", { name: "Edit" }).click();
  await dialog.getByRole("combobox", { name: "How often" }).click();
  await page.getByRole("option", { name: "Weekdays" }).click();
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toContainText(/Weekdays at 7:30/);

  await dialog.getByRole("switch").click();
  await expect(dialog).toContainText("Paused");

  // The background job creates the thread; with no API key its reply fails.
  await dialog.getByRole("button", { name: /^Run .* now$/ }).click();
  const run = dialog.getByRole("link", { name: /Last run|Running now/ });
  await expect(run).toBeVisible();
  await shoot("schedules-list");
  await page.setViewportSize({ width: 375, height: 720 });
  await shoot("schedules-list-375");
  await dialog.getByRole("button", { name: "New schedule" }).click();
  await shoot("schedules-form-375");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await page.setViewportSize({ width: 1280, height: 720 });

  await dialog.getByRole("button", { name: /^Options for/ }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await expect(dialog).toContainText("Look for bugs");
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(dialog).toContainText("Paused");

  const [schedule] = await backend.client.query(api.schedules.list, {
    projectId,
  });
  expect(schedule).toMatchObject({ every: "weekdays", minute: 450 });
});
