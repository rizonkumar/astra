import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { expect, test } from "./helpers";

const README = `# Project

<p align="center"><img src="./logo.svg" width="64" alt="Logo"></p>

See the [guide](docs/guide.md) or [setup](#set-up). Not [this](gone.md).

- [x] Done
- [ ] To do

| Script | What it does |
| ------ | ------------ |
| \`dev\` | Starts it    |

${"A paragraph.\n\n".repeat(60)}## Set up

\`\`\`bash
npm install
\`\`\`
`;

test("previews a Markdown file next to its source", async ({
  page,
  backend: { client, seedProject },
}) => {
  page.setDefaultTimeout(8_000);
  const projectId = await seedProject("static", "markdown");
  const createFile = (name: string, content: string, parentId?: Id<"files">) =>
    client.mutation(api.files.createFile, {
      projectId,
      name,
      content,
      parentId,
    });
  const docs = await client.mutation(api.files.createFolder, {
    projectId,
    name: "docs",
  });
  await createFile("guide.md", "# The guide\n", docs);
  await createFile(
    "logo.svg",
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle cx="5" cy="5" r="4" fill="gray"/></svg>',
  );
  await createFile("NOTES.md", README);
  const shoot = async (name: string) => {
    if (!process.env.SHOTS) return;
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
  };

  await page.goto(`/projects/${projectId}`);
  await page.getByRole("treeitem", { name: "NOTES.md" }).click();
  const editor = page.getByRole("textbox", { name: "Editor: NOTES.md" });
  const toggle = page.getByRole("button", { name: "Markdown preview" });
  await toggle.click();
  const preview = page.getByRole("region", { name: "Markdown preview" });
  await expect(preview.getByRole("heading", { name: "Project" })).toBeVisible();
  await expect(editor).toBeVisible();
  await expect
    .poll(() =>
      preview
        .getByRole("img", { name: "Logo" })
        .evaluate((image: HTMLImageElement) => image.naturalWidth),
    )
    .toBeGreaterThan(0);
  await expect(
    preview.getByTitle("gone.md isn't in this project"),
  ).toBeVisible();
  await shoot("markdown-light");

  // It follows typing before anything is saved, and the source's scrolling.
  await editor.click();
  await page.keyboard.press("ControlOrMeta+Home");
  await page.keyboard.type("# Typed now\n\n");
  await expect(
    preview.getByRole("heading", { name: "Typed now" }),
  ).toBeVisible();
  await page.keyboard.press("ControlOrMeta+End");
  await expect(
    preview.getByRole("heading", { name: "Set up" }),
  ).toBeInViewport();

  // Links: a heading, then another file with its preview.
  await page.keyboard.press("ControlOrMeta+Home");
  const setup = preview.getByRole("link", { name: "setup" });
  await expect(setup).toBeInViewport();
  await setup.click();
  await expect(
    preview.getByRole("heading", { name: "Set up" }),
  ).toBeInViewport();
  await preview.getByRole("link", { name: "guide" }).click();
  await expect(
    preview.getByRole("heading", { name: "The guide" }),
  ).toBeVisible();

  // On a phone the preview takes the source's place.
  await page.setViewportSize({ width: 375, height: 800 });
  await expect(preview).toBeVisible();
  await expect(page.locator(".cm-editor")).toBeHidden();
  await shoot("markdown-phone");
  await toggle.click();
  await expect(preview).toBeHidden();
  await expect(page.locator(".cm-editor")).toBeVisible();
});
