import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { expect, internalKey, test } from "./helpers";

/** Boots a real WebContainer and asks npm, so it isn't run by default. */
test.describe("packages", () => {
  test.skip(
    process.env.E2E_PREVIEW !== "1",
    "Needs network access for npm; set E2E_PREVIEW=1",
  );
  test.setTimeout(240_000);
  test.use({ actionTimeout: 15_000 });

  test("a package that is added is installed in the running preview", async ({
    page,
    backend: { client, seedProject },
  }) => {
    const projectId = await seedProject("vite-react", "packages");
    const manifest = async () =>
      (await client.query(api.files.getFiles, { projectId })).find(
        ({ name }) => name === "package.json",
      )?.content;
    const before = await manifest();

    await page.goto(`/projects/${projectId}`);
    await page.getByRole("tab", { name: "Preview" }).click();
    const app = page.frameLocator('iframe[title="App preview"]');
    const heading = app.getByRole("heading", { level: 1 });
    await expect(heading).toBeVisible({ timeout: 150_000 });

    await page.getByRole("button", { name: "Project menu" }).click();
    await page.getByRole("menuitem", { name: "Packages…" }).click();
    const dialog = page.getByRole("dialog", { name: "Packages" });
    await dialog
      .getByRole("textbox", { name: "Search npm to add a package" })
      .fill("nanoid");
    await dialog
      .getByRole("button", { name: "Add nanoid", exact: true })
      .click();
    await expect(dialog.getByText("Installing in the preview…")).toBeVisible();
    expect(await manifest()).toContain('"nanoid": "^');
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(heading).toBeVisible({ timeout: 90_000 });

    // The app can use it without a restart by hand.
    const source = (await client.query(api.files.getFiles, { projectId })).find(
      ({ name }) => name === "App.tsx",
    )!;
    await client.mutation(api.files.updateFile, {
      id: source._id,
      content: `import { nanoid } from "nanoid";\nexport const App = () => <h1>{"id " + nanoid(8).length}</h1>;\n`,
    });
    await expect(heading).toHaveText("id 8", { timeout: 60_000 });
    expect(before).not.toContain("nanoid");
  });

  test("changes the package.json of the branch in the editor", async ({
    page,
    backend: { client, seedProject },
  }) => {
    const key = internalKey();
    const projectId = await seedProject("vite-react", "branch-packages");
    const conversationId = await client.mutation(api.conversations.create, {
      projectId,
      title: "Branch thread",
      onBranch: true,
    });
    const started = await client.mutation(api.system.startExchange, {
      internalKey: key,
      conversationId,
      content: "Change the page",
      mode: "agent",
    });
    const branchId = started.branchId as Id<"branches">;
    await client.mutation(api.system.updateFile, {
      internalKey: key,
      projectId,
      branchId,
      run: { messageId: started.assistantMessageId, runId: started.runId },
      path: "src/App.tsx",
      edits: [{ find: "Hello from Vite + React", replace: "On the branch" }],
    });
    await page.addInitScript(
      ([project, branch]) =>
        localStorage.setItem(
          "flint-editor-branch",
          JSON.stringify({
            state: { byProject: { [project]: branch } },
            version: 0,
          }),
        ),
      [projectId, branchId] as const,
    );
    await page.goto(`/projects/${projectId}`);
    await page.getByRole("tab", { name: "Preview" }).click();
    const title = page
      .frameLocator('iframe[title="App preview"]')
      .getByRole("heading", { level: 1 });
    await expect(title).toBeVisible({ timeout: 150_000 });
    if ((await title.textContent()) !== "On the branch") {
      await page.getByRole("button", { name: /^Preview of/ }).click();
      await page.getByRole("menuitemradio", { name: /^flint\// }).click();
    }
    await expect(title).toHaveText("On the branch", { timeout: 90_000 });

    const packageJson = async () => {
      const layer = await client.query(api.branches.layer, {
        branchId,
        paginationOpts: { numItems: 50, cursor: null },
      });
      return layer.page.find(({ path }) => path === "package.json");
    };
    await page.getByRole("button", { name: "Project menu" }).click();
    await page.getByRole("menuitem", { name: "Packages…" }).click();
    const dialog = page.getByRole("dialog", { name: "Packages" });
    await expect(dialog).toContainText("on flint/");
    await dialog
      .getByRole("button", { name: "Remove @types/react-dom" })
      .click();
    await expect(dialog.getByText("Installing in the preview…")).toBeVisible();
    expect(await packageJson()).toBeDefined();
    expect(JSON.stringify(await packageJson())).not.toContain(
      "@types/react-dom",
    );
    // Main's stays as it was.
    const files = await client.query(api.files.getFiles, { projectId });
    expect(
      files.find(({ name }) => name === "package.json")?.content,
    ).toContain("@types/react-dom");
    await expect(title).toHaveText("On the branch", { timeout: 90_000 });
  });
});
