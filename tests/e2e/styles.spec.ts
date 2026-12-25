import { api } from "../../convex/_generated/api";
import { expect, test } from "./helpers";

const CSS = `@import "tailwindcss";

:root {
  --brand: #7c5cff;
}

@theme inline {
  --color-brand: var(--brand);
}

.card {
  color: #ff0000;
  colr: blue;
}
`;

const CARD = `export const Card = () => (
  <section className="rounded-xl bg-brand p-4 text-red-500 p-6">
    <p className="font-medium">Hello</p>
  </section>
);
`;

test("CSS colours and mistakes, and the project's Tailwind classes", async ({
  page,
  backend,
}) => {
  const projectId = await backend.seedProject("vite-react", "styles");
  for (const [name, content] of [
    ["theme.css", CSS],
    ["Card.tsx", CARD],
  ]) {
    await backend.client.mutation(api.files.createFile, {
      projectId,
      name,
      content,
    });
  }
  page.setDefaultTimeout(8_000);
  await page.goto(`/projects/${projectId}`);
  const tree = page.getByRole("tree", { name: "Project files" });
  await tree.getByRole("treeitem", { name: "Card.tsx" }).click();
  const code = page.getByRole("textbox", { name: "Editor: Card.tsx" });
  const completion = page.locator(".cm-tooltip-autocomplete");
  const shoot = async (name: string) => {
    if (!process.env.SHOTS) return;
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
  };

  // Swatches for the theme's own colour and Tailwind's; the clash is marked.
  await expect(code.locator(".cm-swatch")).toHaveCount(2, { timeout: 30_000 });
  const clash = code.locator(".cm-lintRange-warning");
  await expect(clash).toHaveText("p-6");
  // Hovering can scroll the line, and a tooltip waits for the mouse to move.
  await expect(async () => {
    await page.mouse.move(0, 0);
    await clash.hover();
    await expect(page.locator(".cm-tooltip-lint")).toContainText(
      '"p-4" and "p-6" both set padding',
      { timeout: 2_000 },
    );
  }).toPass({ timeout: 15_000 });
  await shoot("styles-clash");

  // What a class does.
  await code.getByText(/rounded-xl/).hover();
  await expect(page.locator(".cm-type-info").first()).toBeVisible();

  // Suggestions, with the project's colour first among its matches.
  await code.getByText("font-medium").click();
  await page.keyboard.press("End");
  for (let index = 0; index < '">Hello</p>'.length; index++) {
    await page.keyboard.press("ArrowLeft");
  }
  await page.keyboard.type(" bg-br");
  await expect(completion.getByRole("option").first()).toHaveText(/^bg-brand/);
  await expect(completion.locator(".cm-swatch").first()).toBeVisible();
  await shoot("styles-complete");
  await page.waitForTimeout(150);
  await page.keyboard.press("Enter");
  await expect(code).toContainText('"font-medium bg-brand"');
  await page.keyboard.type(" hov");
  await expect(completion.getByRole("option").first()).toHaveText(/^hover:/);
  await page.waitForTimeout(150);
  await page.keyboard.press("Enter");
  await page.keyboard.type("underl");
  await expect(completion.getByRole("option").first()).toHaveText(/^underline/);
  await page.waitForTimeout(150);
  await page.keyboard.press("Enter");
  await expect(code).toContainText('"font-medium bg-brand hover:underline"');

  // The stylesheet.
  await tree.getByRole("treeitem", { name: "theme.css" }).click();
  const css = page.getByRole("textbox", { name: "Editor: theme.css" });
  await expect(css.locator(".cm-lintRange-warning")).toHaveText("colr");
  await expect(css.locator(".cm-swatch")).toHaveCount(3);
  await css.getByRole("button", { name: "Change #ff0000" }).click();
  const picker = page.getByRole("dialog", {
    name: "Change the colour #ff0000",
  });
  const hex = picker.getByRole("textbox", { name: "Hex code of the colour" });
  await hex.fill("#00aa55");
  await hex.press("Enter");
  await expect(picker).toBeHidden();
  await expect(css).toContainText("color: #00aa55;");
  await css.getByText("#00aa55").click();
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await page.keyboard.type("displ");
  await expect(completion).toContainText("display");
  await shoot("styles-css");
  await page.keyboard.press("Escape");
  await expect(page.getByTitle(/^0 errors, [1-9] warnings?/)).toBeVisible();
});
