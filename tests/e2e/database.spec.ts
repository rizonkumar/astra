import { readFile } from "node:fs/promises";

import { Client } from "pg";

import { api } from "../../convex/_generated/api";
import { expect, internalKey, test } from "./helpers";

/** A throwaway Postgres; the app must allow its host (FLINT_DATABASE_HOSTS). */
const URL = process.env.FLINT_TEST_DATABASE_URL;

test("a project's own database: connect, look, approve, disconnect", async ({
  page,
  backend,
}) => {
  test.skip(!URL, "Set FLINT_TEST_DATABASE_URL to run this spec.");
  const table = `e2e_${Date.now().toString(36)}`;
  const database = new Client({ connectionString: URL });
  await database.connect();
  await database.query(
    `create table ${table} (id int primary key, title text not null, done boolean);
     insert into ${table} select n, 'Todo ' || n, null from generate_series(1, 60) n`,
  );
  const shoot = async (name: string) => {
    if (!process.env.SHOTS) return;
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
  };

  try {
    const projectId = await backend.seedProject("vite-react", "database");
    page.setDefaultTimeout(10_000);
    // Wide enough for the panel to list the tables beside the rows.
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`/projects/${projectId}`);
    await page.getByTitle(/^0 errors/).click();
    const panel = page.getByRole("region", { name: "Panel" });
    await panel.getByRole("tab", { name: "Database" }).click();
    await panel.getByRole("button", { name: "Connect a database" }).click();

    const dialog = page.getByRole("dialog", { name: "Connect a database" });
    const field = dialog.getByLabel("Connection string", { exact: true });
    await field.fill("postgres://u:p@10.0.0.5/db");
    await dialog.getByRole("button", { name: "Connect", exact: true }).click();
    await expect(dialog.getByRole("alert")).toContainText("Supabase and Neon");
    await field.fill("postgres://u:p@aws-0-eu.pooler.supabase.com/db");
    await expect(dialog.getByLabel("Publishable key")).toBeVisible();
    await shoot("database-connect");
    await field.fill(URL!);
    await dialog.getByRole("button", { name: "Connect", exact: true }).click();
    await expect(dialog).toBeHidden({ timeout: 20_000 });
    await expect(
      page.getByText("Your app can use DATABASE_URL."),
    ).toBeVisible();

    // Tables, rows and pages.
    await panel.getByRole("button", { name: table }).click();
    const rows = panel.getByRole("region", { name: `Rows of ${table}` });
    await expect(
      rows.getByRole("gridcell", { name: "Todo 1", exact: true }),
    ).toBeVisible();
    await expect(panel.getByText("Rows 1–50")).toBeVisible();
    await shoot("database-rows");
    await panel.getByRole("button", { name: "Next rows" }).click();
    await expect(panel.getByText("Rows 51–60")).toBeVisible();

    // The panel looks again after the agent changed something.
    await database.query(`update ${table} set title = 'Fresh' where id = 51`);
    await backend.client.mutation(api.projectDatabases.markChanged, {
      internalKey: internalKey(),
      projectId,
    });
    await expect(rows.getByRole("gridcell", { name: "Fresh" })).toBeVisible();

    // Sorted, filtered, copied and saved.
    const cells = rows.getByRole("gridcell");
    await rows.getByRole("button", { name: /^Primary key id/ }).click();
    await rows.getByRole("button", { name: /^Primary key id/ }).click();
    await expect(cells.first()).toHaveText("60");
    await expect(
      rows.getByRole("columnheader", { name: /^Primary key id/ }),
    ).toHaveAttribute("aria-sort", "descending");
    await shoot("database-sorted");
    await panel.getByRole("textbox", { name: "Filter rows" }).fill("todo 5");
    await expect(cells.nth(1)).toHaveText("Todo 59");
    await expect(rows.getByRole("row")).toHaveCount(11);
    await page
      .context()
      .grantPermissions(["clipboard-read", "clipboard-write"]);
    const clipboard = () => page.evaluate(() => navigator.clipboard.readText());
    await cells.first().focus();
    await page.keyboard.press("ArrowRight");
    await expect(cells.nth(1)).toBeFocused();
    await page.keyboard.press("ControlOrMeta+c");
    await expect.poll(clipboard).toBe("Todo 59");
    await cells.nth(1).click({ button: "right" });
    await shoot("database-menu");
    await page.getByRole("menuitem", { name: "Copy row as JSON" }).click();
    await expect
      .poll(async () => JSON.parse(await clipboard()))
      .toEqual({ id: 59, title: "Todo 59", done: null });
    const download = page.waitForEvent("download");
    await panel
      .getByRole("button", { name: "Export matching rows as CSV" })
      .click();
    const saved = await download;
    expect(saved.suggestedFilename()).toBe(`${table}.csv`);
    const csv = (await readFile(await saved.path(), "utf8")).split("\r\n");
    expect(csv.slice(0, 2)).toEqual(["id,title,done", "59,Todo 59,"]);
    expect(csv).toHaveLength(12);
    await panel.getByRole("textbox", { name: "Filter rows" }).fill("nobody");
    await panel.getByRole("button", { name: "Show all rows" }).click();
    await expect(panel.getByText("Rows 1–50")).toBeVisible();

    // Disconnecting leaves the data where it is.
    await panel.getByRole("button", { name: "Database connection" }).click();
    const current = page.getByRole("dialog", { name: "Database" });
    await shoot("database-connected");
    await current.getByRole("button", { name: "Disconnect…" }).click();
    await page.getByRole("button", { name: "Disconnect database" }).click();
    await expect(
      panel.getByRole("button", { name: "Connect a database" }),
    ).toBeVisible();
    const { rows: left } = await database.query(`select 1 from ${table}`);
    expect(left).toHaveLength(60);
  } finally {
    await database.query(`drop table ${table}`);
    await database.end();
  }
});

const SQL = `create table todos (
  id bigint generated always as identity primary key,
  title text not null
);
drop table old_todos;`;

test("the agent's cards: a change to approve, and a rule to keep", async ({
  page,
  backend: { client, seedProject },
}) => {
  const key = internalKey();
  const projectId = await seedProject("vite-react", "cards");
  const conversationId = await client.mutation(api.conversations.create, {
    projectId,
    title: "Todos",
  });
  const started = await client.mutation(api.system.startExchange, {
    internalKey: key,
    conversationId,
    content: "Store the todos in the database",
    mode: "agent",
  });
  const run = { messageId: started.assistantMessageId, runId: started.runId };
  const shoot = async (name: string) => {
    if (!process.env.SHOTS) return;
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
  };
  await client.mutation(api.mcp.requestApproval, {
    internalKey: key,
    ...run,
    kind: "database",
    server: "Neon · ep-cool/app",
    tool: "Create todos table",
    args: SQL,
  });
  await page.goto(`/agent/${projectId}?thread=${conversationId}`);
  const card = page.getByRole("region", { name: "Approve Create todos table" });
  await expect(card).toContainText("Neon · ep-cool/app");
  await expect(card.getByLabel("SQL")).toHaveText(SQL);
  await expect(card).toContainText("This deletes from your database");
  await expect(card.getByRole("button", { name: "Always allow" })).toHaveCount(
    0,
  );
  await shoot("database-approve");
  await card.getByRole("button", { name: "Deny" }).click();
  await expect(card).toBeHidden();

  await client.mutation(api.system.setRuleOffer, {
    internalKey: key,
    ...run,
    rule: "Use the Button component in src/ui, never a plain <button>.",
  });
  const offer = page.getByRole("region", { name: "Suggested rule" });
  await expect(offer).toBeHidden();
  await client.mutation(api.system.finishMessage, {
    internalKey: key,
    ...run,
    status: "completed",
    content: "Swapped the plain button for `Button`.",
  });
  await expect(offer).toBeVisible();
  await shoot("rule-offer");
  await offer.getByRole("button", { name: "Save rule" }).click();
  await expect(page.getByText("Saved to")).toBeVisible();
  await shoot("rule-saved");
  const [rules] = await client.query(api.conversations.projectRules, {
    projectId,
  });
  expect(rules.content).toContain("- Use the Button component in src/ui");
});
