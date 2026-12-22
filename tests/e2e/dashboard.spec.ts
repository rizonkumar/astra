import {
  expect,
  openDashboard,
  projectIdFromUrl,
  test,
  uniqueName,
} from "./helpers";

test("dashboard loads with starters and the project list", async ({
  page,
  backend,
}) => {
  // The list has its filter once there is a project.
  await backend.seedProject("static", "listed");
  await openDashboard(page);

  const starters = page.getByRole("region", { name: "Or start from" });
  for (const name of ["React app", "Next.js", "Express API", "Static site"]) {
    await expect(
      starters.getByRole("button", { name: new RegExp(`^${name}`) }),
    ).toBeVisible();
  }
  await expect(
    page.getByRole("searchbox", { name: "Filter projects" }),
  ).toBeVisible();
  await expect(
    page.getByRole("textbox", {
      name: "Describe an app for the agent to build",
    }),
  ).toBeVisible();
});

test("creates a project from the Static site template", async ({
  page,
  backend,
}) => {
  const name = uniqueName("static");
  await openDashboard(page);

  await page
    .getByRole("region", { name: "Or start from" })
    .getByRole("button", { name: /^Static site/ })
    .click();
  const dialog = page.getByRole("dialog", { name: "New project" });
  await expect(
    dialog.getByRole("radio", { name: /^Static site/ }),
  ).toBeChecked();
  await dialog.getByRole("textbox", { name: "Name" }).fill(name);
  await dialog.getByRole("button", { name: "Create project" }).click();

  await page.waitForURL(/\/projects\/[a-z0-9]+/);
  backend.track(projectIdFromUrl(page.url()));

  await expect(
    page.getByRole("navigation", { name: "Project" }).getByText(name),
  ).toBeVisible();
  const tree = page.getByRole("tree", { name: "Project files" });
  for (const file of ["index.html", "script.js", "style.css"]) {
    await expect(tree.getByRole("treeitem", { name: file })).toBeVisible();
  }

  // Back on the dashboard, the new project is listed.
  await page.getByRole("link", { name: "All projects" }).click();
  await expect(page.getByRole("link", { name, exact: true })).toBeVisible();
});
