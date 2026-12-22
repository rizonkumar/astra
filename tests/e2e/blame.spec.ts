import { api } from "../../convex/_generated/api";
import { expect, signInAs, test } from "./helpers";

test("shows who last changed each line", async ({ page, backend }) => {
  const shoot = async (name: string) => {
    if (!process.env.SHOTS) return;
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
  };
  const { client } = backend;
  const projectId = await backend.seedProject("static", "blame");
  const file = (await client.query(api.files.getFiles, { projectId })).find(
    ({ name }) => name === "index.html",
  )!;
  const token = await client.mutation(api.members.createInvite, {
    projectId,
    role: "editor",
  });
  const ann = signInAs("e2e_ann", "Ann Lee");
  await ann.mutation(api.members.accept, { token });
  await client.mutation(api.files.updateFile, {
    id: file._id,
    content: "one\ntwo\nthree\nfour",
  });
  await ann.mutation(api.files.updateFile, {
    id: file._id,
    content: "one\ntwo by Ann\nthree by Ann\nfour",
  });

  await page.goto(`/projects/${projectId}`);
  await page.getByRole("treeitem", { name: "index.html" }).dblclick();
  const editor = page.getByLabel("Editor: index.html");
  await expect(editor).toContainText("two by Ann");
  const column = page.locator(".cm-blame-gutter");
  await expect(column).toHaveCount(0);

  await page.keyboard.press("Control+Shift+p");
  await page.getByPlaceholder("Type a command…").fill("who changed each line");
  await page.keyboard.press("Enter");
  const names = column.locator(".cm-blame-name").filter({ hasText: /./ });
  await expect(names).toHaveText(["You", "Ann Lee", "You"]);

  // Typing marks the line at once; the server agrees after the save.
  await editor.getByText("three by Ann").click();
  await page.keyboard.press("End");
  await page.keyboard.type(" and me");
  await expect(names).toHaveText(["You", "Ann Lee", "You", "You"]);
  await shoot("blame");
  await page.waitForTimeout(4_000);
  await expect(names).toHaveText(["You", "Ann Lee", "You", "You"]);

  // The history says whose version each one is.
  await page.getByRole("tab", { name: "File history" }).click();
  await expect(page.getByRole("list", { name: "Versions" })).toContainText(
    "Ann Lee",
  );
  await shoot("history-names");
  await page.setViewportSize({ width: 375, height: 720 });
  await page.getByRole("tab", { name: "Code" }).click();
  await expect(names.first()).toBeVisible();
  await shoot("blame-phone");
});
