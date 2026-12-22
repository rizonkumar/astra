import { expect, test } from "./helpers";

test("TypeScript errors, completions, definitions and references", async ({
  page,
  backend,
}) => {
  const projectId = await backend.seedProject("vite-react", "types");
  page.setDefaultTimeout(8_000);
  await page.goto(`/projects/${projectId}`);
  const tree = page.getByRole("tree", { name: "Project files" });
  await tree.getByRole("treeitem", { name: "src" }).click();
  await tree.getByRole("treeitem", { name: "App.tsx" }).click();
  const editor = page.getByRole("textbox", { name: "Editor: App.tsx" });
  await editor.click();
  const shoot = async (name: string) => {
    if (!process.env.SHOTS) return;
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
  };

  // A live error, in the editor and in the Problems panel.
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.insertText(
    "\n/** Doubles a number. */\nexport const double = (value: number) => value * 2;\nconst total = double(4);\ntotal = 5;\n",
  );
  const error = editor.locator(".cm-lintRange-error");
  await expect(error).toHaveText("total", { timeout: 30_000 });
  await expect(page.getByTitle(/^1 error, 0 warnings/)).toBeVisible();
  await error.hover();
  await expect(page.locator(".cm-tooltip-lint")).toContainText(
    "Cannot assign to 'total' because it is a constant.",
  );
  await shoot("intel-error");

  // Types on hover.
  await editor.getByText("double", { exact: true }).last().hover();
  await expect(page.locator(".cm-type-info")).toContainText(
    "Doubles a number.",
  );
  await shoot("intel-hover");

  // Members by type.
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type("total.toF");
  const completion = page.locator(".cm-tooltip-autocomplete");
  await expect(completion).toContainText("toFixed");
  await shoot("intel-complete");
  await page.waitForTimeout(150);
  await page.keyboard.press("Enter");
  await expect(editor).toContainText("total.toFixed");

  // Definition, then references.
  await editor.getByText("double", { exact: true }).last().click();
  await page.keyboard.press("Shift+F12");
  const references = page.getByRole("dialog", { name: "References" });
  await expect(references.getByRole("option")).toHaveCount(2);
  await shoot("intel-references");
  await page.keyboard.press("Escape");
  await page.keyboard.press("F12");
  await expect(
    page.locator(".cm-activeLine", { hasText: "export const double" }),
  ).toBeVisible();
});

test("checks code against its packages' types once they are installed", async ({
  page,
  backend,
}) => {
  test.skip(
    process.env.E2E_PREVIEW !== "1",
    "Needs network access for npm install; set E2E_PREVIEW=1",
  );
  test.setTimeout(240_000);
  const projectId = await backend.seedProject("vite-react", "types");
  await page.goto(`/projects/${projectId}`);
  const tree = page.getByRole("tree", { name: "Project files" });
  await tree.getByRole("treeitem", { name: "src" }).click();
  await tree.getByRole("treeitem", { name: "App.tsx" }).click();
  const editor = page.getByRole("textbox", { name: "Editor: App.tsx" });
  await editor.click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.insertText(
    '\nexport const useText = () => useState<number>("text");\n',
  );
  // Nothing to say yet: this could be a type that isn't loaded.
  await expect(page.getByTitle(/^0 errors, 0 warnings/)).toBeVisible();

  await page.getByRole("tab", { name: "Preview" }).click();
  await expect(
    page.getByRole("textbox", { name: "Preview address" }),
  ).toBeVisible({ timeout: 180_000 });
  await page.getByRole("tab", { name: "Code" }).click();
  await expect(editor.locator(".cm-lintRange-error")).toHaveText('"text"', {
    timeout: 60_000,
  });
  await expect(page.getByTitle(/^1 error, 0 warnings/)).toBeVisible();
  await editor.getByText("useState").first().hover();
  await expect(page.locator(".cm-type-info")).toContainText("useState");
  if (process.env.SHOTS) {
    await page.screenshot({ path: `${process.env.SHOTS}/intel-packages.png` });
  }
});
