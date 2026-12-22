import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { expect, internalKey, signInAs, test, uniqueName } from "./helpers";

const ann = () => signInAs("e2e_ann", "Ann Lee");

test("joins a project by link, first to look and then to edit", async ({
  page,
}) => {
  const shoot = async (name: string) => {
    if (!process.env.SHOTS) return;
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
  };
  const owner = ann();
  const name = uniqueName("together");
  const projectId = await owner.mutation(api.projects.createFromTemplate, {
    templateId: "static",
    name,
  });
  try {
    const files = await owner.query(api.files.getFiles, { projectId });
    const index = files.find((file) => file.name === "index.html")!;
    const contentNow = async () =>
      (await owner.query(api.files.getFile, { id: index._id }))?.content ?? "";
    await owner.mutation(api.files.updateFile, {
      id: index._id,
      content: "first\nsecond\nthird\n",
    });
    const token = await owner.mutation(api.members.createInvite, {
      projectId,
      role: "viewer",
    });
    // A thread of Ann's, for her name on it.
    const conversationId = await owner.mutation(api.conversations.create, {
      projectId,
      title: "Ann's thread",
    });
    const { assistantMessageId, runId } = await owner.mutation(
      api.system.startExchange,
      {
        internalKey: internalKey(),
        conversationId,
        content: "Make the heading bigger",
        mode: "agent",
      },
    );
    await owner.mutation(api.system.finishMessage, {
      internalKey: internalKey(),
      messageId: assistantMessageId,
      runId,
      content: "It is bigger now.",
      status: "completed",
    });

    await page.goto(`/join/${token}`);
    await expect(
      page.getByRole("heading", { name: `Join ${name}` }),
    ).toBeVisible();
    await expect(page.getByText(/Ann Lee invited you to view/)).toBeVisible();
    await shoot("join");
    await page.getByRole("button", { name: "Join project" }).click();
    await page.waitForURL(new RegExp(projectId));
    await page.goto(`/projects/${projectId}`);

    // Looking only.
    await expect(page.getByText("View only", { exact: true })).toBeVisible();
    await expect(page.getByText(/ask Ann Lee for edit access/)).toBeVisible();
    await expect(page.getByText("Ann Lee", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "New file" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Deploy" })).toHaveCount(0);
    await page.getByRole("treeitem", { name: "index.html" }).dblclick();
    const editor = page.getByLabel("Editor: index.html");
    await expect(editor).toContainText("second");
    await editor.click();
    await page.keyboard.type("nope");
    await expect(editor).not.toContainText("nope");
    await page.getByRole("tab", { name: "Source Control" }).click();
    await expect(page.getByText("GitHub is up to the owner")).toBeVisible();
    await shoot("viewer");
    await page.getByRole("tab", { name: "Explorer" }).click();

    // Ann lets them edit, and it shows without a reload.
    await owner.mutation(api.members.setRole, {
      projectId,
      userId: "dev_user",
      role: "editor",
    });
    await expect(page.getByText("View only", { exact: true })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "New file" })).toBeVisible();

    // Both type in one file at the same time: nobody loses a line.
    await editor.getByText("first").click();
    await page.keyboard.press("Home");
    await page.keyboard.type("my ");
    await owner.mutation(api.files.updateFile, {
      id: index._id,
      content: "first\nsecond\nAnn's third\n",
      base: "first\nsecond\nthird\n",
    });
    await page.keyboard.type("own ");
    await expect(editor).toContainText("Ann's third");
    await expect(editor).toContainText("my own first");
    await expect.poll(contentNow).toBe("my own first\nsecond\nAnn's third\n");

    // Ann opens the same file.
    await owner.mutation(api.members.here, { projectId, fileId: index._id });
    const faces = page.getByRole("button", { name: "Here now: Ann Lee" });
    await expect(faces).toBeVisible();
    await expect(
      page.getByRole("img", { name: "Open by Ann Lee" }),
    ).toHaveCount(1);
    // Her cursor shows in it, and follows her.
    const place = (line: number, column: number) => ({ line, column });
    const caret = page.locator(".cm-remote-caret");
    await owner.mutation(api.members.moveCursor, {
      fileId: index._id,
      anchor: place(3, 0),
      head: place(3, 5),
    });
    await expect(caret).toHaveText("Ann Lee");
    await expect(page.locator(".cm-remote-selection")).toHaveText("Ann's");
    // And she gets this one's.
    await editor.getByText("second").click();
    await page.keyboard.press("End");
    await expect
      .poll(() => owner.query(api.members.cursors, { fileId: index._id }))
      .toMatchObject([{ userId: "dev_user", head: { line: 2, column: 6 } }]);
    await shoot("editor-together");
    await faces.click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("In index.html");
    await expect(
      dialog.getByRole("button", { name: /Create invite link/ }),
    ).toHaveCount(0);
    await shoot("people-member");
    await page.keyboard.press("Escape");

    // The Agent layout and the dashboard with someone else's project.
    await page.goto(`/agent/${projectId}?thread=${conversationId}`);
    await expect(page.getByText("Ann Lee", { exact: true })).toBeVisible();
    // Her threads are listed for the others, but not theirs to change.
    const others = page.getByRole("region", {
      name: "From others in this project",
    });
    await others.getByRole("link", { name: "Ann's thread" }).click({
      button: "right",
    });
    await expect(
      page.getByRole("menuitem", { name: "Copy link" }),
    ).toBeVisible();
    await expect(page.getByRole("menuitem", { name: "Delete" })).toHaveCount(0);
    await page.keyboard.press("Escape");
    await shoot("agent-together");
    await page.setViewportSize({ width: 375, height: 720 });
    await shoot("agent-together-375");
    await page.goto(`/projects/${projectId}`);
    await expect(page.getByRole("navigation").first()).toBeVisible();
    await shoot("editor-together-375");
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto("/projects");
    const shared = page.getByText(/Shared by Ann Lee/);
    await shared.scrollIntoViewIfNeeded();
    // The last thing that happened in it, whoever did it.
    await expect(page.getByText("Ann's thread")).toBeVisible();
    await shoot("dashboard-shared");
    await page.getByRole("button", { name: `Actions for ${name}` }).click();
    await expect(page.getByRole("menuitem", { name: "Delete" })).toHaveCount(0);
    await page.keyboard.press("Escape");

    // Taken out while it is open: the project closes.
    await page.goto(`/projects/${projectId}`);
    await expect(page.getByRole("treeitem").first()).toBeVisible();
    await owner.mutation(api.members.remove, { projectId, userId: "dev_user" });
    await expect(
      page.getByRole("heading", { name: "You can't open this project" }),
    ).toBeVisible();
  } finally {
    await owner.mutation(api.trash.deleteProject, {
      id: projectId as Id<"projects">,
    });
  }
});

test("invites someone, changes what they can do and removes them", async ({
  page,
  context,
  backend,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const projectId = await backend.seedProject("static", "invite");
  const shoot = async (name: string) => {
    if (!process.env.SHOTS) return;
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
  };
  await page.goto(`/projects/${projectId}`);
  await page.getByRole("button", { name: "Share", exact: true }).click();
  await shoot("share-popover");
  await page.getByRole("button", { name: /Invite people/ }).click();
  const dialog = page.getByRole("dialog", { name: "People" });
  await dialog.getByRole("button", { name: "Create invite link" }).click();
  await expect(dialog.getByRole("listitem")).toHaveCount(2);
  await expect(dialog).toContainText("ends in 7 days");
  const link = await page.evaluate(() => navigator.clipboard.readText());
  const token = link.slice(link.lastIndexOf("/") + 1);
  expect(link).toContain("/join/");

  const guest = ann();
  await guest.mutation(api.members.accept, { token });
  await guest.mutation(api.members.here, { projectId });
  await expect(dialog).toContainText("Ann Lee");
  await expect(dialog).toContainText("Here now");
  await shoot("people-owner");
  await page.setViewportSize({ width: 375, height: 720 });
  await shoot("people-owner-375");
  await page.setViewportSize({ width: 1280, height: 720 });

  await dialog.getByRole("combobox", { name: "What Ann Lee can do" }).click();
  await page.getByRole("option", { name: "Can view" }).click();
  await expect
    .poll(
      async () =>
        (await guest.query(api.projects.getById, { id: projectId }))?.role,
    )
    .toBe("viewer");

  await dialog.getByRole("button", { name: /Turn off the link/ }).click();
  await expect(dialog.getByRole("list", { name: "Invite links" })).toHaveCount(
    0,
  );
  await dialog.getByRole("combobox", { name: "What Ann Lee can do" }).click();
  await page.getByRole("option", { name: "Remove…" }).click();
  await page.getByRole("button", { name: "Remove", exact: true }).click();
  await expect(dialog).not.toContainText("Ann Lee");
  expect(await guest.query(api.projects.getById, { id: projectId })).toBeNull();
});
