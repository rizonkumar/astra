import { api } from "../../convex/_generated/api";
import { expect, test } from "./helpers";

const MODEL = "ollama:llama3.2:latest";

test.describe("live model run", () => {
  test.skip(
    process.env.E2E_OLLAMA !== "1",
    "Needs Ollama with llama3.2 and Inngest; set E2E_OLLAMA=1",
  );
  test.setTimeout(180_000);

  test("Ask mode with llama3.2 answers a question", async ({
    page,
    backend,
  }) => {
    const projectId = await backend.seedProject("static", "ask");
    const { chatModel } = await backend.client.query(api.settings.get, {});
    await backend.client.mutation(api.settings.update, { chatModel: MODEL });
    try {
      await page.goto(`/agent/${projectId}`);
      await expect(
        page.getByRole("combobox", { name: /^Agent model: llama3\.2/ }),
      ).toBeVisible();

      await page.getByRole("button", { name: /^Mode:/ }).click();
      await page.getByRole("menuitemradio", { name: /^Ask/ }).click();
      await expect(
        page.getByRole("button", { name: "Mode: Ask" }),
      ).toBeVisible();

      const composer = page.getByRole("combobox", {
        name: "Message the Flint agent",
      });
      await composer.fill(
        "What is 2 + 2? Reply with only the number, no tools needed.",
      );
      await page.getByRole("button", { name: "Send message" }).click();

      await page.waitForURL(/thread=/);
      const reply = page.getByRole("article", { name: "Flint reply" });
      // The footer (model, tokens) appears once the run has finished.
      await expect(reply).toContainText("llama3.2", { timeout: 150_000 });
      await expect(reply).toContainText("Ask · no files changed");
      await expect(
        reply.getByRole("paragraph").filter({ hasText: /\b4\b/ }),
      ).toBeVisible();
      await expect(reply.getByRole("button", { name: "Retry" })).toBeVisible();
    } finally {
      await backend.client.mutation(api.settings.update, { chatModel });
    }
  });
});
