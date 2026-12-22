import { api } from "../../convex/_generated/api";
import { expect, test } from "./helpers";

/** Serves one page with a known set of problems, without any packages. */
const SERVER = `const http = require("node:http");

// A plain 1600 × 1200 picture, shown at 160 × 120.
const picture = () => {
  const size = 1600 * 1200 * 3;
  const file = Buffer.alloc(54 + size, 200);
  file.fill(0, 0, 54);
  file.write("BM");
  file.writeUInt32LE(54 + size, 2);
  file.writeUInt32LE(54, 10);
  file.writeUInt32LE(40, 14);
  file.writeInt32LE(1600, 18);
  file.writeInt32LE(1200, 22);
  file.writeUInt16LE(1, 26);
  file.writeUInt16LE(24, 28);
  return file;
};
const good = \`<!doctype html><html lang="en"><head><title>Good</title></head>
<body><main><h1>All fine</h1></main></body></html>\`;
const bad = \`<!doctype html><html lang="en"><head><title>Shop</title>
<script src="/slow.js"></script></head>
<body style="margin:0;font:16px sans-serif">
<main><h1>Shop</h1>
<img src="/big.bmp" width="160" height="120">
<input type="text">
<p style="color:#bbb;background:#fff">Hard to read</p>
<div id="late"></div><p style="height:300px">Moves down</p>
<div style="height:6000px"></div>
<img src="/big.bmp?2" width="1600" height="1200" alt="Far down">
</main>
<script>setTimeout(() => { late.style.height = "400px"; }, 300);</script>
</body></html>\`;

http.createServer((request, response) => {
  if (request.url.startsWith("/big.bmp")) {
    response.setHeader("content-type", "image/bmp");
    return response.end(picture());
  }
  if (request.url === "/slow.js") {
    response.setHeader("content-type", "text/javascript");
    return response.end("");
  }
  response.setHeader("content-type", "text/html");
  response.end(request.url === "/good" ? good : bad);
}).listen(3000);
`;

test("the Checks tab says how to start", async ({ page, backend }) => {
  const projectId = await backend.seedProject("static", "checks");
  await page.goto(`/projects/${projectId}`);
  // Shortcuts work once the workspace shows.
  await expect(page.getByRole("tree")).toBeVisible();
  await page.keyboard.press("Control+j");
  await page.getByRole("tab", { name: "Checks" }).click();
  await expect(
    page.getByText(/Finds accessibility and speed problems/),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Open the Preview" }),
  ).toBeVisible();
});

test.describe("checking", () => {
  test.skip(
    process.env.E2E_PREVIEW !== "1",
    "Needs network access for the container; set E2E_PREVIEW=1",
  );
  test.setTimeout(150_000);

  test("finds a page's problems and hands one to the agent", async ({
    page,
    backend,
  }) => {
    const shoot = async (name: string) => {
      if (!process.env.SHOTS) return;
      await page.waitForTimeout(400);
      await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
    };
    const projectId = await backend.seedProject("static", "checks");
    const { client } = backend;
    const files = await client.query(api.files.getFiles, { projectId });
    await client.mutation(api.files.updateFile, {
      id: files.find((file) => file.name === "package.json")!._id,
      content: JSON.stringify({ scripts: { dev: "node app.cjs" } }),
    });
    await client.mutation(api.files.createFile, {
      projectId,
      name: "app.cjs",
      content: SERVER,
    });
    await page.goto(`/projects/${projectId}`);
    await page.getByRole("tab", { name: "Preview" }).click();
    const checkPage = page.getByRole("button", { name: "Check this page" });
    await expect(checkPage).toBeEnabled({ timeout: 90_000 });
    await checkPage.click();

    const list = page.getByRole("list", { name: "Page problems" });
    await expect(list).toBeVisible({ timeout: 45_000 });
    await expect(list).toContainText("Images must have alternative text");
    await expect(list).toContainText(/Form elements must have labels/);
    await expect(list).toContainText(/contrast/);
    await expect(list).toContainText("Images are much larger than");
    await expect(list).toContainText("Images far down the page load");
    await expect(list).toContainText("Scripts hold up the first paint");
    await expect(list).toContainText("The page jumps around");

    await list
      .getByRole("button", { name: /Images are much larger/ })
      .first()
      .click();
    await expect(list).toContainText("1600 × 1200 shown at 160 × 120");
    await list.getByTitle("Show in the preview").first().click();
    const app = page.frameLocator('iframe[title="App preview"]');
    await expect(app.locator("[data-flint-picker]")).toBeVisible();
    await shoot("checks");
    await expect(app.locator("[data-flint-picker]")).toHaveCount(0);

    await list
      .getByRole("button", { name: /Fix with agent: Images must have/ })
      .click();
    await expect(
      page.getByText(/Fix this accessibility problem on \/:/),
    ).toBeVisible();

    // A page without any.
    const address = page.getByRole("textbox", { name: "Preview address" });
    await address.fill("/good");
    await address.press("Enter");
    await expect(address).toHaveValue("/good");
    await expect(checkPage).toBeEnabled({ timeout: 30_000 });
    await checkPage.click();
    await expect(page.getByText(/No problems found on \/good/)).toBeVisible({
      timeout: 45_000,
    });
    await shoot("checks-good");
  });
});
