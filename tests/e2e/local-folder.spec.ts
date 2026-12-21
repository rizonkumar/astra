import path from "node:path";

import { expect, openDashboard, projectIdFromUrl, test } from "./helpers";

const FIXTURE = path.join(__dirname, "..", "fixtures", "local-folder");

test("imports a local folder through the webkitdirectory input", async ({
  page,
  backend,
}) => {
  // The project is named after the folder and exists before it opens.
  backend.trackByName("local-folder");
  await openDashboard(page);
  await page.getByRole("button", { name: "Open local folder" }).click();
  const dialog = page.getByRole("dialog", { name: "Open local folder" });
  await expect(dialog).toBeVisible();

  // Chromium would open the File System Access picker; the hidden input is
  // the fallback other browsers use, and Playwright can fill it with a folder.
  await page.getByTestId("local-folder-input").setInputFiles(FIXTURE);

  // package.json, index.html, src/main.js and .gitignore; node_modules and
  // the .gitignored debug.log are left out.
  const summary = dialog.getByText(/^Imported \d+ files?/);
  await expect(summary).toHaveText(
    /^Imported 4 files · skipped 2 \(.*node_modules/,
  );

  await dialog.getByRole("button", { name: "Open project" }).click();
  await page.waitForURL(/\/(projects|agent)\/[a-z0-9]+/);
  backend.track(projectIdFromUrl(page.url()));

  if (!page.url().includes("/projects/")) {
    await page.goto(`/projects/${projectIdFromUrl(page.url())}`);
  }
  const tree = page.getByRole("tree", { name: "Project files" });
  await expect(
    tree.getByRole("treeitem", { name: "index.html" }),
  ).toBeVisible();
  await expect(tree.getByRole("treeitem", { name: "src" })).toBeVisible();
  await expect(
    tree.getByRole("treeitem", { name: "package.json" }),
  ).toBeVisible();
  await expect(
    tree.getByRole("treeitem", { name: "node_modules" }),
  ).toHaveCount(0);
  await expect(tree.getByRole("treeitem", { name: "debug.log" })).toHaveCount(
    0,
  );
});
