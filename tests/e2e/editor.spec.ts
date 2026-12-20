import { expect, test } from "./helpers";

test("editing a file saves it", async ({ page, backend }) => {
  const projectId = await backend.seedProject("static", "editor");
  await page.goto(`/projects/${projectId}`);

  await page
    .getByRole("tree", { name: "Project files" })
    .getByRole("treeitem", { name: "script.js" })
    .click();
  const editor = page.getByRole("textbox", { name: "Editor: script.js" });
  await expect(editor).toBeVisible();
  await expect(page.getByRole("tab", { name: /^script\.js/ })).toHaveAttribute(
    "aria-selected",
    "true",
  );

  const marker = `// saved by e2e ${Date.now()}`;
  await editor.click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.press("Enter");
  await page.keyboard.type(marker);

  const statusBar = page.getByRole("contentinfo", { name: "Status bar" });
  await expect(statusBar.getByText("Unsaved changes")).toBeVisible();
  await expect(statusBar.getByText("Saved", { exact: true })).toBeVisible();

  // The edit survives a reload, so it reached the backend.
  await page.reload();
  await page
    .getByRole("tree", { name: "Project files" })
    .getByRole("treeitem", { name: "script.js" })
    .click();
  await expect(
    page.getByRole("textbox", { name: "Editor: script.js" }),
  ).toContainText(marker);
});
