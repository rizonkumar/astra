import { expect, test } from "./helpers";

/** Boots a real WebContainer and installs from npm, so it isn't run by default. */
test.describe("preview", () => {
  test.skip(
    process.env.E2E_PREVIEW !== "1",
    "Needs network access for npm install; set E2E_PREVIEW=1",
  );
  test.setTimeout(240_000);
  test.use({ actionTimeout: 10_000 });

  test("address bar, console, devices and the element picker", async ({
    page,
    backend,
  }) => {
    const projectId = await backend.seedProject("vite-react", "preview");
    await page.goto(`/projects/${projectId}`);
    await page.getByRole("tab", { name: "Preview" }).click();

    const address = page.getByRole("textbox", { name: "Preview address" });
    await expect(address).toHaveValue("/", { timeout: 180_000 });
    const pick = page.getByRole("button", {
      name: "Select an element to change",
    });
    await expect(pick).toBeEnabled({ timeout: 60_000 });
    const app = page.frameLocator('iframe[title="App preview"]');
    await expect(app.locator("#root")).not.toBeEmpty();
    if (process.env.SHOTS) {
      await page.screenshot({ path: `${process.env.SHOTS}/preview.png` });
    }

    // Address, back and forward.
    await address.fill("/hello?x=1");
    await address.press("Enter");
    await expect(pick).toBeEnabled({ timeout: 30_000 });
    await expect(address).toHaveValue("/hello?x=1");
    await app.locator("#root").evaluate(() => {
      history.pushState(null, "", "/pushed");
    });
    await expect(address).toHaveValue("/pushed");
    await page.getByRole("button", { name: "Back", exact: true }).click();
    await expect(address).toHaveValue("/hello?x=1");
    await expect(pick).toBeEnabled({ timeout: 30_000 });
    await expect(page).toHaveURL(new RegExp(projectId));

    // Console: messages, errors and failed requests.
    await page.getByRole("button", { name: "Show output" }).click();
    await page.getByRole("tab", { name: /^Console/ }).click();
    await app.locator("#root").evaluate(async () => {
      console.log("hello %s", "there", { a: [1, 2] });
      console.error(new Error("went wrong"));
      setTimeout(() => {
        throw new TypeError("uncaught one");
      });
      await fetch("http://localhost:1/nope").catch(() => undefined);
    });
    const list = page.getByRole("list", { name: "Console messages" });
    await expect(list).toContainText("hello there { a: [1, 2] }");
    await expect(list).toContainText("Error: went wrong");
    await expect(list).toContainText("Uncaught TypeError: uncaught one");
    await expect(list).toContainText("GET http://localhost:1/nope failed");
    if (process.env.SHOTS) {
      await page.screenshot({ path: `${process.env.SHOTS}/console.png` });
    }

    // A device keeps the page loaded and sets its width.
    await page.getByRole("button", { name: /^Screen size/ }).click();
    await page.getByRole("menuitemradio", { name: /Phone/ }).click();
    await expect
      .poll(() => app.locator("#root").evaluate(() => window.innerWidth))
      .toBe(390);
    await expect(list).toContainText("hello there");
    if (process.env.SHOTS) {
      await page.screenshot({ path: `${process.env.SHOTS}/phone.png` });
    }

    // Picking hands the element and its source file to the agent.
    await pick.click();
    const heading = app.getByRole("heading").first();
    await heading.hover();
    if (process.env.SHOTS) {
      await page.screenshot({ path: `${process.env.SHOTS}/picking.png` });
    }
    await heading.click();
    await expect(page.getByText("<h1>", { exact: true }).first()).toBeVisible();
    await expect(pick).toHaveAttribute("aria-pressed", "false");
    if (process.env.SHOTS) {
      await page.screenshot({ path: `${process.env.SHOTS}/picked.png` });
    }
  });
});
