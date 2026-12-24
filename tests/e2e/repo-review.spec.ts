import { expect, openDashboard, test } from "./helpers";

test("settings forms close on Esc without closing Settings, and rules survive it", async ({
  page,
}) => {
  page.setDefaultTimeout(8_000);
  await openDashboard(page);
  await page
    .getByRole("banner")
    .getByRole("button", { name: "Settings" })
    .click();
  const dialog = page.getByRole("dialog", { name: "Settings" });
  const sections = dialog.getByRole("navigation", {
    name: "Settings sections",
  });
  await sections.getByRole("button", { name: "Agent", exact: true }).click();

  const rules = dialog.getByRole("textbox", { name: "My rules" });
  const saved = await rules.inputValue();
  await rules.fill(`${saved}\nNot saved yet`);

  await dialog.getByRole("button", { name: "New skill" }).click();
  const name = dialog.getByRole("textbox", { name: "Name" });
  await name.fill("draft");
  await expect(dialog.getByRole("button", { name: /^Edit \// })).toHaveCount(
    await dialog
      .getByRole("button", { name: /^Edit \//, disabled: true })
      .count(),
  );
  // Typed text is asked about first, and "Keep editing" leaves it there.
  const question = page.getByRole("alertdialog", {
    name: "Discard your changes?",
  });
  await name.press("Escape");
  await question.getByRole("button", { name: "Keep editing" }).click();
  await expect(name).toHaveValue("draft");
  await name.press("Escape");
  await question.getByRole("button", { name: "Discard" }).click();
  await expect(question).toBeHidden();
  await expect(dialog).toBeVisible();
  await expect(name).toBeHidden();

  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  // The shortcut also works while typing somewhere.
  await page.getByRole("textbox").first().focus();
  await page.keyboard.press("Control+Comma");
  await expect(rules).toHaveValue(/Not saved yet$/);
  await dialog.getByRole("button", { name: "Discard" }).click();
  await expect(rules).toHaveValue(saved);
});

test("on a phone, tapping the open file shows it again", async ({
  page,
  backend,
}) => {
  page.setDefaultTimeout(8_000);
  await page.setViewportSize({ width: 375, height: 800 });
  const projectId = await backend.seedProject("static", "phone-files");
  await page.goto(`/projects/${projectId}`);
  const files = page.getByRole("tab", { name: "Files" });
  const code = page.getByRole("tab", { name: "Code" });
  await files.click();
  const file = page.getByRole("treeitem", { name: "index.html" });
  await file.click();
  await expect(code).toHaveAttribute("aria-selected", "true");
  await files.click();
  await file.click();
  await expect(code).toHaveAttribute("aria-selected", "true");
});

test("New file works from another sidebar view and with the tree collapsed", async ({
  page,
  backend,
}) => {
  page.setDefaultTimeout(8_000);
  const projectId = await backend.seedProject("static", "new-file");
  await page.goto(`/projects/${projectId}`);
  await expect(page.getByRole("treeitem").first()).toBeVisible();
  const newFile = async () => {
    await page.keyboard.press("Control+Shift+P");
    await page.getByRole("dialog").getByRole("combobox").fill("New file");
    await page
      .getByRole("option", { name: /^New file/ })
      .first()
      .click();
    const input = page.getByRole("textbox", { name: "New file name" });
    await expect(input).toBeVisible();
    await input.press("Escape");
  };
  await page.keyboard.press("Control+Shift+F");
  await expect(page.getByRole("treeitem").first()).toBeHidden();
  await newFile();
  await page.getByRole("button", { expanded: true, name: /new-file/ }).click();
  await expect(page.getByRole("treeitem").first()).toBeHidden();
  await newFile();
});
