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

  it("has no place for other messages, or another product's settings", () => {
    expect(settingsPlace("Couldn't reach Ollama.")).toBeNull();
    expect(settingsPlace("Reconnect GitHub in your account settings.")).toBe(
      null,
    );
  });
});
