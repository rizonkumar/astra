import type { Id } from "../../convex/_generated/dataModel";
import { api } from "../../convex/_generated/api";
import { expect, test, type Backend } from "./helpers";

const packageJson = (test: string, devDependencies = {}) =>
  JSON.stringify(
    { name: "app", type: "module", scripts: { test }, devDependencies },
    null,
    2,
  );

/** A project of only these files at its root. */
const seedFiles = async (
  { client, seedProject }: Backend,
  files: Record<string, string>,
) => {
  const projectId = await seedProject("static", "tests");
  const existing = await client.query(api.files.getFiles, { projectId });
  const ids: Record<string, Id<"files">> = {};
  for (const [name, content] of Object.entries(files)) {
    const file = existing.find((item) => item.name === name && !item.parentId);
    if (file) {
      await client.mutation(api.files.updateFile, { id: file._id, content });
      ids[name] = file._id;
    } else {
      ids[name] = await client.mutation(api.files.createFile, {
        projectId,
        name,
        content,
      });
    }
  }
  return { projectId, ids };
};

const shoot = async (page: import("@playwright/test").Page, name: string) => {
  if (!process.env.SHOTS) return;
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
};

test("lists the project's test files, or how to get some", async ({
  page,
  backend,
}) => {
  const { projectId, ids } = await seedFiles(backend, {
    "package.json": packageJson("echo none"),
  });
  await page.goto(`/projects/${projectId}`);
  await page.getByRole("tab", { name: "Tests" }).click();
  const panel = page.getByRole("region", { name: "Tests" });
  await expect(panel.getByText("No tests set up")).toBeVisible();
  await shoot(page, "tests-none");
  await panel.getByRole("button", { name: "Set up with agent" }).click();
  await expect(page.getByText(/Set up Vitest for this project/)).toBeVisible();

  await backend.client.mutation(api.files.updateFile, {
    id: ids["package.json"],
    content: packageJson("vitest run"),
  });
  await expect(panel.getByText("No test files yet")).toBeVisible();
  await backend.client.mutation(api.files.createFile, {
    projectId,
    name: "math.test.js",
    content: "",
  });
  await expect(panel.getByText("1 file · Vitest")).toBeVisible();
  await panel.getByRole("button", { name: "math.test.js" }).first().click();
  await expect(page.getByRole("tab", { name: /math\.test\.js/ })).toBeVisible();
});

test.describe("running", () => {
  test.skip(
    process.env.E2E_PREVIEW !== "1",
    "Needs network access for npm install; set E2E_PREVIEW=1",
  );
  test.setTimeout(240_000);

  test("runs Vitest: all, one test, and a file that can't load", async ({
    page,
    backend,
  }) => {
    const { projectId, ids } = await seedFiles(backend, {
      "package.json": packageJson("vitest run", { vitest: "^3.2.4" }),
      "math.js": "export const add = (a, b) => a - b;\n",
      "math.test.js": `import { describe, expect, it } from "vitest";
import { add } from "./math.js";

describe("add", () => {
  it("adds two numbers", () => {
    expect(add(2, 2)).toBe(4);
  });
  it("keeps zero (0) + 0", () => {
    expect(add(0, 0)).toBe(0);
  });
});
`,
      "broken.test.js": `import "./missing.js";\n`,
    });
    await page.goto(`/projects/${projectId}`);
    await page.getByRole("tab", { name: "Tests" }).click();
    const panel = page.getByRole("region", { name: "Tests" });
    await panel.getByRole("button", { name: "Run all tests" }).click();
    await expect(panel.getByText("Getting the project ready…")).toBeVisible();
    await shoot(page, "tests-running");
    await expect(panel.getByText("2 failed · 1 passed")).toBeVisible({
      timeout: 200_000,
    });
    await expect(
      panel.getByText(/expected \+?0 to be 4/).first(),
    ).toBeVisible();
    await expect(panel.getByText(/missing\.js/).first()).toBeVisible();
    await expect(
      page.getByRole("tab", { name: "Tests (2 failing)" }),
    ).toBeVisible();
    await shoot(page, "tests-failed");

    // To the line that failed.
    await panel
      .getByRole("button", { name: /adds two numbers/ })
      .first()
      .click();
    await expect(page.locator(".cm-activeLine").first()).toContainText(
      "toBe(4)",
    );

    // One test alone; the others keep what is known of them.
    await backend.client.mutation(api.files.updateFile, {
      id: ids["math.js"],
      content: "export const add = (a, b) => a + b;\n",
    });
    await panel
      .getByRole("button", { name: "Run adds two numbers" })
      .click({ force: true });
    await expect(panel.getByText("1 failed · 2 passed")).toBeVisible({
      timeout: 60_000,
    });

    await panel
      .getByRole("button", { name: "Fix failing tests with agent" })
      .click();
    await expect(
      page.getByText(/Fix this error \(npx vitest run\)/),
    ).toBeVisible();
    await shoot(page, "tests-fix");
    await page.setViewportSize({ width: 375, height: 740 });
    await page.getByRole("tab", { name: "Files" }).click();
    await expect(panel.getByText("1 failed · 2 passed")).toBeVisible();
    await shoot(page, "tests-phone");
  });

  test("runs node --test", async ({ page, backend }) => {
    const { projectId } = await seedFiles(backend, {
      "package.json": packageJson("node --test"),
      "sum.test.js": `import { test } from "node:test";
import assert from "node:assert";
test("sums", () => assert.equal(1 + 1, 2));
test("breaks", () => assert.equal(1, 2));
`,
    });
    await page.goto(`/projects/${projectId}`);
    await page.getByRole("tab", { name: "Tests" }).click();
    const panel = page.getByRole("region", { name: "Tests" });
    await panel.getByRole("button", { name: "Run all tests" }).click();
    await expect(panel.getByText("1 failed · 1 passed")).toBeVisible({
      timeout: 200_000,
    });
  });
});
