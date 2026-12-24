import { api } from "../../convex/_generated/api";
import { expect, test } from "./helpers";

const MODEL = "ollama:llama3.2:latest";

test.describe("thread memory", () => {
  test.skip(
    process.env.E2E_OLLAMA !== "1",
    "Needs Ollama with llama3.2 and Inngest; set E2E_OLLAMA=1",
  );
  test.setTimeout(240_000);

  test("/compact replaces earlier messages with a summary", async ({
    page,
    backend,
  }) => {
    const projectId = await backend.seedProject("static", "compact");
    const { chatModel } = await backend.client.query(api.settings.get, {});
    await backend.client.mutation(api.settings.update, { chatModel: MODEL });
    try {
      await page.goto(`/agent/${projectId}`);
      await page.getByRole("button", { name: /^Mode:/ }).click();
      await page.getByRole("menuitemradio", { name: /^Ask/ }).click();

      const composer = page.getByRole("combobox", {
        name: "Message the Flint agent",
      });
      await composer.fill(
        "My favourite number is 42. Reply with only OK, no tools needed.",
      );
      await page.getByRole("button", { name: "Send message" }).click();
      await page.waitForURL(/thread=/);
      const reply = page.getByRole("article", { name: "Flint reply" });
      // The footer (model, tokens) appears once the run has finished.
      await expect(reply).toContainText("llama3.2", { timeout: 150_000 });

      await composer.fill("/compact");
      await composer.press("Enter");
      const divider = page.getByRole("button", {
        name: /Earlier messages summarised/,
      });
      await expect(divider).toBeVisible({ timeout: 120_000 });
      await divider.click();
      await expect(divider).toHaveAttribute("aria-expanded", "true");
      await expect(page.getByText(/42/).last()).toBeVisible();
    } finally {
      await backend.client.mutation(api.settings.update, { chatModel });
    }
  });
});
