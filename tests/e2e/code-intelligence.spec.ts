import { api } from "../../convex/_generated/api";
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

  // References under the line, then as a list, then the definition.
  await editor.getByText("double", { exact: true }).last().click();
  await page.keyboard.press("Shift+F12");
  const peek = page.getByRole("region", { name: "References of double" });
  await expect(peek.getByRole("option")).toHaveCount(2);
  await shoot("intel-peek");
  await page.keyboard.press("Escape");
  await expect(peek).toBeHidden();
  await page.keyboard.press("Shift+Alt+F12");
  const references = page.getByRole("dialog", { name: "References" });
  await expect(references.getByRole("option")).toHaveCount(2);
  await shoot("intel-references");
  await page.keyboard.press("Escape");
  await page.keyboard.press("F12");
  await expect(
    page.locator(".cm-activeLine", { hasText: "export const double" }),
  ).toBeVisible();

  // What a call takes, also when typing doesn't wait for the answer.
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type("\ndouble(12");
  const hint = page.locator(".cm-parameter-hint");
  await expect(hint).toContainText("value: number");
  await page.keyboard.press("Escape");
  await expect(hint).toBeHidden();
  // Words in brackets inside text are no call.
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type(';\nconst note = "double (12');
  await page.waitForTimeout(1_000);
  await expect(hint).toBeHidden();
});

test("renames a symbol in every file, fixes imports and tidies them", async ({
  page,
  backend,
}) => {
  const projectId = await backend.seedProject("vite-react", "refactor");
  const createFile = (name: string, content: string) =>
    backend.client.mutation(api.files.createFile, { projectId, name, content });
  await createFile("maths.ts", "export const add = (a: number) => a + 1;\n");
  await createFile(
    "other.ts",
    'import { add } from "./maths";\n\nexport const three = add(2);\n',
  );
  await createFile(
    "main.ts",
    'import { add } from "./maths";\n\nadd(1);\nthree;\n',
  );
  page.setDefaultTimeout(8_000);
  await page.goto(`/projects/${projectId}`);
  const tree = page.getByRole("tree", { name: "Project files" });
  await tree.getByRole("treeitem", { name: "main.ts" }).click();
  const editor = page.getByRole("textbox", { name: "Editor: main.ts" });
  const shoot = async (name: string) => {
    if (!process.env.SHOTS) return;
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
  };

  const error = editor.locator(".cm-lintRange-error");
  await expect(error).toHaveText("three", { timeout: 30_000 });
  await error.hover();
  await expect(page.locator(".cm-fix").first()).toBeVisible();
  await shoot("refactor-tooltip");
  await page.mouse.move(0, 0);
  await expect(page.locator(".cm-tooltip-hover")).toHaveCount(0);

  // Rename: the open file changes in its editor, the others are saved.
  await editor.getByText("add", { exact: true }).last().click();
  await page.keyboard.press("F2");
  const rename = page.getByRole("dialog", { name: "Rename symbol" });
  await expect(rename).toContainText("5 places in 3 files");
  await shoot("refactor-rename");
  await page.keyboard.type("1x");
  await expect(rename.getByRole("button", { name: "Rename" })).toBeDisabled();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("increment");
  await page.keyboard.press("Enter");
  await expect(page.getByText("Renamed 5 places in 3 files")).toBeVisible();
  await expect(editor).toContainText("increment(1);");
  const text = async (name: string) => {
    const files = await backend.client.query(api.files.getFiles, { projectId });
    return files.find((file) => file.name === name)?.content;
  };
  expect(await text("maths.ts")).toContain("export const increment =");
  expect(await text("other.ts")).toContain("three = increment(2)");

  // The fix for the unknown name adds its import.
  await editor.getByText("three", { exact: true }).click();
  await page.keyboard.press("Control+Alt+.");
  const fixes = page.getByRole("dialog", { name: "Quick fix" });
  await expect(fixes.getByRole("option").first()).toBeVisible();
  await shoot("refactor-fixes");
  await fixes.getByRole("option", { name: /import .*\.\/other/i }).click();
  await expect(editor).toContainText('from "./other"');
  await expect(error).toHaveCount(0);
  await expect.poll(() => text("main.ts")).toContain('from "./other"');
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

test("shows what the project's own ESLint says, with its fixes", async ({
  page,
  backend: { client, seedProject },
}) => {
  test.skip(
    process.env.E2E_PREVIEW !== "1",
    "Needs network access for npm install; set E2E_PREVIEW=1",
  );
  test.setTimeout(240_000);
  const projectId = await seedProject("vite-react", "eslint");
  const files = await client.query(api.files.getFiles, { projectId });
  const manifest = files.find(({ name }) => name === "package.json")!;
  const parsed = JSON.parse(manifest.content!) as {
    devDependencies: Record<string, string>;
  };
  parsed.devDependencies.eslint = "^9.0.0";
  await client.mutation(api.files.updateFile, {
    id: manifest._id,
    content: JSON.stringify(parsed, null, 2),
  });
  await client.mutation(api.files.createFile, {
    projectId,
    name: "eslint.config.js",
    content:
      'export default [{ files: ["**/*.js"], rules: { "no-var": "error" } }];\n',
  });
  await client.mutation(api.files.createFile, {
    projectId,
    name: "old.js",
    content: "var count = 1;\nconsole.log(count);\n",
  });

  await page.goto(`/projects/${projectId}`);
  await page.getByRole("treeitem", { name: "old.js" }).click();
  const editor = page.getByRole("textbox", { name: "Editor: old.js" });
  await expect(editor).toBeVisible();
  await page.getByRole("tab", { name: "Preview" }).click();
  await expect(
    page.getByRole("textbox", { name: "Preview address" }),
  ).toBeVisible({ timeout: 180_000 });
  await page.getByRole("tab", { name: "Code" }).click();
  const error = editor.locator(".cm-lintRange-error");
  await expect(error).toHaveText("var count = 1;", { timeout: 60_000 });
  await expect(page.getByTitle(/^1 error, 0 warnings/)).toBeVisible();
  await error.hover();
  const tooltip = page.locator(".cm-tooltip-lint");
  await expect(tooltip).toContainText("Unexpected var");
  if (process.env.SHOTS) {
    await page.screenshot({ path: `${process.env.SHOTS}/eslint.png` });
  }
  await tooltip.getByRole("button", { name: "Fix no-var" }).click();
  await expect(editor).toContainText("let count = 1;");
  await expect(error).toHaveCount(0);
  await expect(page.getByTitle(/^0 errors, 0 warnings/)).toBeVisible();
});
