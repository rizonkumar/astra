import type { Page } from "@playwright/test";

import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { gitBlobSha } from "../../convex/lib/git";
import { expect, internalKey, test, type Backend } from "./helpers";

const lines = (changes: Record<number, string> = {}) =>
  Array.from({ length: 30 }, (_, index) =>
    index in changes ? changes[index] : `<p>Line ${index + 1}</p>`,
  ).join("\n") + "\n";

const BASE = lines();
const THEIRS = lines({ 4: "<h1>From main</h1>", 25: "<p>Only main</p>" });
const MINE = lines({ 4: "<h1>From the branch</h1>", 14: "<p>Only mine</p>" });

const shoot = async (page: Page, name: string) => {
  if (!process.env.SHOTS) return;
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
};

const indexHtml = async ({ client }: Backend, projectId: Id<"projects">) =>
  (await client.query(api.files.getFiles, { projectId })).find(
    ({ name }) => name === "index.html",
  )!;

test("merges a thread branch's conflict part by part", async ({
  page,
  backend,
}) => {
  const { client, seedProject } = backend;
  const key = internalKey();
  const projectId = await seedProject("static", "merge");
  const file = await indexHtml(backend, projectId);
  await client.mutation(api.files.updateFile, { id: file._id, content: BASE });
  const conversationId = await client.mutation(api.conversations.create, {
    projectId,
    title: "Clashing thread",
    onBranch: true,
  });
  const started = await client.mutation(api.system.startExchange, {
    internalKey: key,
    conversationId,
    content: "Change the heading",
    mode: "agent",
  });
  const run = { messageId: started.assistantMessageId, runId: started.runId };
  await client.mutation(api.system.updateFile, {
    internalKey: key,
    projectId,
    branchId: started.branchId as Id<"branches">,
    run,
    path: "index.html",
    content: MINE,
  });
  await client.mutation(api.system.finishMessage, {
    internalKey: key,
    ...run,
    status: "completed",
    content: "Done.",
  });
  await client.mutation(api.files.updateFile, {
    id: file._id,
    content: THEIRS,
  });

  await page.goto(`/agent/${projectId}?thread=${conversationId}`);
  await page.getByRole("button", { name: "Review", exact: true }).click();
  await page.getByRole("button", { name: "Merge", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "index.html" });
  const save = dialog.getByRole("button", { name: "Save merged file" });
  await expect(dialog.getByRole("status")).toHaveText(
    "0 of 1 conflict settled",
  );
  await expect(save).toBeDisabled();
  await expect(dialog.getByText("Changed only in main")).toBeVisible();
  await expect(dialog.getByText("Changed only in branch")).toBeVisible();

  await dialog.getByRole("button", { name: "Use both" }).click();
  const result = dialog.getByLabel("Result, edit it if you need to");
  await expect(result).toHaveValue(
    "<h1>From main</h1>\n<h1>From the branch</h1>",
  );
  await result.fill("<h1>From both</h1>");
  await shoot(page, "merge");

  // On a phone the panel opens as a sheet and the versions stack.
  await page.setViewportSize({ width: 375, height: 720 });
  await expect(dialog).toBeHidden();
  await page.getByRole("button", { name: "Review", exact: true }).click();
  await page.getByRole("button", { name: "Merge", exact: true }).click();
  await dialog.getByRole("button", { name: "Use branch" }).click();
  await result.fill("<h1>From both</h1>");
  await shoot(page, "merge-phone");
  await save.click();
  await expect(dialog).toBeHidden();

  await client.mutation(api.branches.merge, {
    branchId: started.branchId as Id<"branches">,
  });
  expect((await indexHtml(backend, projectId)).content).toBe(
    lines({
      4: "<h1>From both</h1>",
      14: "<p>Only mine</p>",
      25: "<p>Only main</p>",
    }),
  );
});

/** GitHub's part, the text of a blob, is stubbed. */
test("merges a conflict from a GitHub pull", async ({ page, backend }) => {
  const { client, seedProject } = backend;
  const key = internalKey();
  const projectId = await seedProject("static", "merge-github");
  const file = await indexHtml(backend, projectId);
  const blobs = new Map([
    [await gitBlobSha(BASE), BASE],
    [await gitBlobSha(THEIRS), THEIRS],
  ]);
  await client.mutation(api.git.connect, {
    internalKey: key,
    projectId,
    owner: "acme",
    repo: "app",
    branch: "main",
  });
  const apply = async (content: string, force: boolean) =>
    client.mutation(api.git.applyRemote, {
      internalKey: key,
      projectId,
      entries: [
        { path: "index.html", sha: await gitBlobSha(content), content },
      ],
      force,
    });
  await apply(BASE, true);
  await client.mutation(api.files.updateFile, { id: file._id, content: MINE });
  await apply(THEIRS, false);
  await page.route("**/api/git/**", (route) => {
    const url = new URL(route.request().url());
    const content = blobs.get(url.searchParams.get("sha") ?? "");
    return url.pathname.endsWith("/blob") && content !== undefined
      ? route.fulfill({ json: { binary: false, content } })
      : route.fulfill({ status: 404, json: { error: "Not here" } });
  });
  await page.addInitScript(() => localStorage.setItem("theme", "light"));

  await page.goto(`/projects/${projectId}`);
  await page.getByRole("tab", { name: "Source control" }).click();
  await page.getByRole("button", { name: /^index\.html, .*conflict/ }).click();
  const dialog = page.getByRole("dialog", { name: "index.html" });
  await dialog.getByRole("button", { name: "Use GitHub", exact: true }).click();
  await expect(dialog.getByRole("status")).toHaveText(
    "1 of 1 conflict settled",
  );
  await shoot(page, "merge-github");
  await dialog.getByRole("button", { name: "Save merged file" }).click();
  await expect(dialog).toBeHidden();
  await expect
    .poll(async () => (await indexHtml(backend, projectId)).content)
    .toBe(
      lines({
        4: "<h1>From main</h1>",
        14: "<p>Only mine</p>",
        25: "<p>Only main</p>",
      }),
    );
});
