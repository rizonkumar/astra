import { api } from "../../convex/_generated/api";
import { expect, test } from "./helpers";

const LONG = `export const first = () => {
  return 1;
};
${"\n".repeat(80)}
class Store {
  load() {
    return first();
  }
}
`;

test("the outline follows the cursor and the text, and jumps", async ({
  page,
  backend,
}) => {
  const projectId = await backend.seedProject("vite-react", "outline");
  const create = (name: string, content: string) =>
    backend.client.mutation(api.files.createFile, { projectId, name, content });
  await create("long.ts", LONG);
  await create("notes.md", "# Plan\n\nText\n\n## Later\n");
  page.setDefaultTimeout(10_000);
  await page.goto(`/projects/${projectId}`);
  const files = page.getByRole("tree", { name: "Project files" });
  await files.getByRole("treeitem", { name: "long.ts" }).click();
  const editor = page.getByRole("textbox", { name: "Editor: long.ts" });
  await editor.click();
  await page.keyboard.press("ControlOrMeta+Home");

  await page.getByRole("tab", { name: "Outline" }).click();
  const outline = page.getByRole("list", { name: "Outline of long.ts" });
  const current = outline.locator('[aria-current="location"]');
  await expect(outline.getByRole("button")).toHaveCount(3);
  await expect(current).toContainText("first");

  // Jumping moves the cursor and the focus.
  await outline.getByRole("button", { name: /^load/ }).click();
  await expect(editor).toBeFocused();
  await expect(page.locator(".cm-activeLine")).toContainText("load()");
  await expect(current).toContainText("load");

  // It keeps up with the text.
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.insertText("export function added() {}\n");
  await expect(outline.getByRole("button", { name: /^added/ })).toBeVisible();
  const filter = page.getByRole("textbox", { name: "Filter outline" });
  await filter.fill("st");
  await expect(outline.getByRole("button")).toHaveCount(2);

  // Another file has its own.
  await page.getByRole("tab", { name: "Explorer" }).click();
  await files.getByRole("treeitem", { name: "notes.md" }).click();
  await page.getByRole("tab", { name: "Outline" }).click();
  await expect(
    page.getByRole("list", { name: "Outline of notes.md" }),
  ).toContainText("Later");
  await expect(filter).toHaveValue("");
});

test("the Problems panel narrows down to errors and the open file", async ({
  page,
  backend,
}) => {
  const projectId = await backend.seedProject("vite-react", "problems");
  const create = (name: string, content: string) =>
    backend.client.mutation(api.files.createFile, { projectId, name, content });
  await create("one.ts", 'const one: number = "a";\nexport { one };\n');
  await create("two.ts", "const two: string = 2;\nexport { two };\n");
  page.setDefaultTimeout(10_000);
  await page.goto(`/projects/${projectId}`);
  const files = page.getByRole("tree", { name: "Project files" });
  await files.getByRole("treeitem", { name: "one.ts" }).dblclick();
  await files.getByRole("treeitem", { name: "two.ts" }).dblclick();
  await page.getByTitle(/^\d+ errors?,/).click();
  const panel = page.getByRole("region", { name: "Panel" });
  await panel.getByRole("button", { name: "Check all files" }).click();
  const list = panel.getByRole("list", { name: "Problems by file" });
  await expect(list).toContainText("one.ts", { timeout: 30_000 });
  await expect(list).toContainText("two.ts");

  await panel.getByRole("button", { name: "This file" }).click();
  await expect(list).not.toContainText("one.ts");
  await expect(list).toContainText("two.ts");
  // It follows the file that is open.
  await page.getByRole("tab", { name: /^one\.ts/ }).click();
  await expect(list).toContainText("one.ts");
  await expect(list).not.toContainText("two.ts");
  await panel.getByRole("textbox", { name: "Filter problems" }).fill("zzz");
  await panel.getByRole("button", { name: "Show all problems" }).click();
  await expect(list).toContainText("two.ts");
});
