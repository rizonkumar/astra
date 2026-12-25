import { api } from "../../convex/_generated/api";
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

test("folders shown as one row stay open when a file comes beside them", async ({
  page,
  backend,
}) => {
  const projectId = await backend.seedProject("static", "chain");
  const { client } = backend;
  const src = await client.mutation(api.files.createFolder, {
    projectId,
    name: "src",
  });
  const lib = await client.mutation(api.files.createFolder, {
    projectId,
    parentId: src,
    name: "lib",
  });
  await client.mutation(api.files.createFile, {
    projectId,
    parentId: lib,
    name: "deep.js",
    content: "",
  });
  await page.goto(`/projects/${projectId}`);
  const tree = page.getByRole("tree", { name: "Project files" });
  await tree.getByRole("treeitem", { name: "src", exact: true }).click();
  const deep = tree.getByRole("treeitem", { name: "deep.js" });
  await expect(deep).toBeVisible();

  // As the agent does it: from outside this page.
  await client.mutation(api.files.createFile, {
    projectId,
    parentId: src,
    name: "beside.js",
    content: "",
  });
  await expect(tree.getByRole("treeitem", { name: "beside.js" })).toBeVisible();
  await expect(deep).toBeVisible();

  // The outer folder still closes with everything in it.
  await tree.getByRole("treeitem", { name: "src", exact: true }).click();
  await expect(deep).toBeHidden();
});
