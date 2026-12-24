import { describe, expect, it } from "vitest";

import { THEMES } from "@/lib/themes";
import { contrastRatio } from "@/lib/themes/contrast";
import { highContrast } from "@/lib/themes/high-contrast";

import { diagramColors } from "./colors";

/** Every fill that text of the diagram is written on. */
const FILLS =
  /^(?:background|primaryColor|secondaryColor|tertiaryColor|mainBkg|noteBkgColor|actorBkg|activationBkgColor|taskBkgColor|activeTaskBkgColor|critBkgColor|pie\d+|cScale\d+|fillType\d+|quadrant\dFill)$/;

describe.each(
  THEMES.flatMap((theme) => [
    { name: theme.id, ui: theme.ui, dark: theme.kind === "dark" },
    {
      name: `${theme.id} in high contrast`,
      ui: highContrast(theme).ui,
      dark: theme.kind === "dark",
    },
  ]),
)("diagram colours of $name", ({ ui, dark }) => {
  const colors = diagramColors(ui, dark) as Record<string, unknown>;

  it("are hex, which Mermaid can read", () => {
    for (const [key, value] of Object.entries(colors)) {
      if (typeof value !== "string" || !/color|bkg|border|fill/i.test(key)) {
        continue;
      }
      expect(value, key).toMatch(/^#[\da-f]{6}$/);
    }
  });

  it("keep text readable on every fill", () => {
    for (const [key, fill] of Object.entries(colors)) {
      if (!FILLS.test(key)) continue;
      expect(
        contrastRatio(String(colors.textColor), String(fill)),
        key,
      ).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("give every slice of a pie a grey of its own", () => {
    const slices = Array.from(
      { length: 12 },
      (_, index) => colors[`pie${index + 1}`],
    );
    expect(new Set(slices).size).toBe(12);
  });

  it("keep branch names readable on their branch", () => {
    for (let index = 0; index < 8; index += 1) {
      expect(
        contrastRatio(
          String(colors[`gitBranchLabel${index}`]),
          String(colors[`git${index}`]),
        ),
      ).toBeGreaterThanOrEqual(3);
    }
  });
});
