import { describe, expect, it } from "vitest";

import { budgetReachedMessage } from "@/features/usage/lib/usage";

import { settingsPlace } from "./settings-place";

describe("settingsPlace", () => {
  it("finds the section a message names", () => {
    const section = (message: string) => settingsPlace(message)?.section;
    expect(section("Add an OpenAI key in Settings → Providers.")).toBe(
      "providers",
    );
    expect(section("Pick one in Settings → Models.")).toBe("models");
    expect(section("Use a public URL in Settings → Local models.")).toBe(
      "local",
    );
    expect(
      section("Empty Recently deleted (Settings → Account) to make room."),
    ).toBe("account");
    expect(settingsPlace(budgetReachedMessage(20))).toEqual({
      section: "usage",
      label: "Change budget",
    });
  });

  it("opens the Figma page for a problem with its token", () => {
    expect(
      settingsPlace(
        "Your Figma token is wrong or has expired. Save a new one in Settings.",
      ),
    ).toMatchObject({ section: "providers", page: "figma" });
  });

  it("opens Providers on the one whose key it is", () => {
    const page = (message: string) => settingsPlace(message)?.page;
    expect(page("Add an OpenAI key in Settings → Providers.")).toBe("openai");
    expect(
      page(
        "Your saved Claude key can't be read anymore. Add it again in Settings → Providers.",
      ),
    ).toBe("anthropic");
    expect(
      page("Groq rejected the API key. Update it in Settings → Providers."),
    ).toBe("groq");
    expect(page("Add a Vercel token in Settings → Providers first.")).toBe(
      "vercel",
    );
    expect(
      page("The AI provider rejected the API key. Settings → Providers."),
    ).toBeUndefined();
  });

  it("has no place for other messages, or another product's settings", () => {
    expect(settingsPlace("Couldn't reach Ollama.")).toBeNull();
    expect(settingsPlace("Reconnect GitHub in your account settings.")).toBe(
      null,
    );
  });
});
