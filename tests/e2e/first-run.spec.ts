import type { AvailableModelsResponse } from "../../src/lib/ai/model-ref";
import { api } from "../../convex/_generated/api";
import { expect, openDashboard, test } from "./helpers";

const PROMPT = "A pomodoro timer";

test("a prompt without a key asks for one, then goes on", async ({
  page,
  backend: { client },
}) => {
  // Connecting picks a model for the user; put theirs back afterwards.
  const { chatModel } = await client.query(api.settings.get, {});
  let connected = false;
  await page.route("**/api/models", async (route) => {
    const body = (await (
      await route.fetch()
    ).json()) as AvailableModelsResponse;
    await route.fulfill({
      json: {
        ...body,
        canStoreKeys: true,
        providers: body.providers.map((provider) => ({
          ...provider,
          available: connected && provider.id === "groq",
        })),
        defaults: { ...body.defaults, chat: "google:gemini-3.8-flash" },
      },
    });
  });
  let key: unknown;
  await page.route("**/api/settings/keys", async (route) => {
    key = route.request().postDataJSON();
    if ((key as { apiKey: string }).apiKey === "wrong-key") {
      await route.fulfill({
        status: 400,
        json: { error: "Groq rejected this key." },
      });
      return;
    }
    connected = true;
    await route.fulfill({ json: { hint: "1234", verified: true } });
  });
  let started: unknown = null;
  await page.route("**/api/projects/create-with-prompt", async (route) => {
    started = route.request().postDataJSON();
    await route.fulfill({ status: 503, json: { error: "Not in this test." } });
  });

  try {
    await client.mutation(api.settings.update, { chatModel: null });
    await openDashboard(page);
    const prompt = page.getByRole("textbox", {
      name: "Describe an app for the agent to build",
    });
    await prompt.fill(PROMPT);
    await prompt.press("Enter");

    const dialog = page.getByRole("dialog", { name: "Connect a model" });
    await expect(dialog).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(
      page.getByText("Connect a model to start the agent."),
    ).toBeVisible();
    await expect(prompt).toHaveValue(PROMPT);
    expect(started).toBeNull();

    await prompt.press("Enter");
    await dialog.getByText("Groq").click();
    const field = dialog.getByLabel("Groq API key");
    await field.fill("wrong-key");
    await dialog.getByRole("button", { name: "Connect" }).click();
    await expect(dialog.getByRole("alert")).toHaveText(
      "Groq rejected this key.",
    );
    await field.fill("gsk_right-key");
    await dialog.getByRole("button", { name: "Connect" }).click();

    await expect(dialog).toBeHidden();
    await expect(page.getByText("Not in this test.")).toBeVisible();
    expect(key).toEqual({ provider: "groq", apiKey: "gsk_right-key" });
    expect(started).toEqual({
      prompt: PROMPT,
      modelRef: "groq:openai/gpt-oss-120b",
    });
  } finally {
    await client.mutation(api.settings.update, { chatModel });
  }
});

test("feedback shows what goes with it", async ({ page }) => {
  await openDashboard(page);
  await page.getByRole("button", { name: /^Account:/ }).click();
  await page.getByRole("menuitem", { name: "Send feedback" }).click();
  const dialog = page.getByRole("dialog", { name: "Send feedback" });
  // Never sent here: it would stay in the local user's data.
  await expect(dialog.getByRole("button", { name: "Send" })).toBeDisabled();
  await dialog.getByRole("textbox").fill("The preview is blank");
  await expect(dialog.getByRole("button", { name: "Send" })).toBeEnabled();
  await expect(dialog.getByText(/^\/projects · Chrome \d+ on /)).toBeVisible();
});

test("crawlers get the public pages and are kept out of the app", async ({
  request,
}) => {
  const robots = await (await request.get("/robots.txt")).text();
  expect(robots).toContain("Disallow: /projects");
  expect(robots).toMatch(/Sitemap: .+\/sitemap\.xml/);
  const sitemap = await (await request.get("/sitemap.xml")).text();
  for (const path of ["/privacy", "/terms"]) expect(sitemap).toContain(path);
});

test("a shared link shows its own title with the picture", async ({
  request,
}) => {
  for (const [path, title] of [
    ["/", "Flint — an AI code editor that runs in your browser"],
    ["/privacy", "Privacy policy"],
  ]) {
    const html = await (await request.get(path)).text();
    expect(html).toContain(`property="og:title" content="${title}"`);
    expect(html).toMatch(/property="og:image" content="[^"]+opengraph-image/);
    expect(html).toContain('name="twitter:card" content="summary_large_image"');
  }
});
