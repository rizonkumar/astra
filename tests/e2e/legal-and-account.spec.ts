import { expect, openDashboard, test } from "./helpers";

test("the legal pages are linked, public and point at each other", async ({
  page,
}) => {
  await page.goto("/");
  await page
    .getByRole("contentinfo")
    .getByRole("link", { name: "Privacy" })
    .click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Privacy policy" }),
  ).toBeVisible();
  await page
    .getByRole("navigation", { name: "Legal" })
    .getByRole("link", { name: "Terms" })
    .click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Terms of service" }),
  ).toBeVisible();
  // The footer's chapters are on the homepage.
  await page
    .getByRole("contentinfo")
    .getByRole("link", { name: "Models" })
    .click();
  await expect(page).toHaveURL(/\/#models$/);
});

test("pages carry a security policy with a new nonce each time", async ({
  request,
}) => {
  const nonceOf = async (path: string) => {
    const response = await request.get(path);
    const policy = response.headers()["content-security-policy"];
    const nonce = /'nonce-([^']+)'/.exec(policy)?.[1];
    expect(policy).toContain("'strict-dynamic'");
    // Every script in the page has it, or it wouldn't run.
    const scripts = (await response.text()).match(/<script\b[^>]*>/g) ?? [];
    expect(scripts.length).toBeGreaterThan(0);
    for (const script of scripts) expect(script).toContain(`nonce="${nonce}"`);
    return nonce;
  };
  expect(await nonceOf("/projects")).not.toBe(await nonceOf("/projects"));
  await nonceOf("/privacy");
});

test("an injected script doesn't run", async ({ page, policy }) => {
  await page.goto("/privacy");
  const ran = await page.evaluate(() => {
    const holder = document.createElement("div");
    holder.innerHTML = `<img src="data:," onerror="window.injected = true">`;
    document.body.append(holder);
    return new Promise<boolean>((resolve) =>
      setTimeout(() => resolve("injected" in window), 500),
    );
  });
  expect(ran).toBe(false);
  expect(policy.splice(0)).toHaveLength(1);
});

test("deleting the account asks for the words first and shows a failure", async ({
  page,
}) => {
  // Never reaches the server: it would delete everything the local user has.
  let sent: unknown = null;
  let fail = true;
  await page.route("**/api/account", async (route) => {
    sent = route.request().postDataJSON();
    await route.fulfill(
      fail
        ? { status: 502, json: { error: "Try again in a minute." } }
        : { json: { deleted: true } },
    );
  });
  await openDashboard(page);
  await page
    .getByRole("banner")
    .getByRole("button", { name: "Settings" })
    .click();
  const settings = page.getByRole("dialog", { name: "Settings" });
  await settings
    .getByRole("navigation", { name: "Settings sections" })
    .getByRole("button", { name: "Account", exact: true })
    .click();
  await expect(settings.getByRole("meter", { name: "Projects" })).toBeVisible();
  await expect(settings.getByRole("meter", { name: "Storage" })).toBeVisible();

  await settings.getByRole("button", { name: "Delete account…" }).click();
  const dialog = page.getByRole("alertdialog", {
    name: "Delete your account?",
  });
  const confirm = dialog.getByRole("button", { name: "Delete account" });
  await expect(confirm).toBeDisabled();
  await dialog.getByRole("textbox").fill("delete my account");
  await confirm.click();
  await expect(page.getByText("Try again in a minute.")).toBeVisible();
  await expect(dialog).toBeVisible();
  expect(sent).toEqual({ confirm: "delete my account" });

  fail = false;
  await confirm.click();
  await expect(page).toHaveURL(/\/$/);
});
