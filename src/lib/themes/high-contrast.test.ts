import { describe, expect, it } from "vitest";

import { contrastRatio } from "./contrast";
import { themesToCss } from "./css";
import {
  HIGH,
  highContrast,
  strengthen,
  SURFACES,
  TEXT_SURFACES,
} from "./high-contrast";
import { THEMES } from "./index";

describe("strengthen", () => {
  it("keeps a colour that is strong enough as it is written", () => {
    expect(strengthen("oklch(0.96 0 0)", ["#000000"], 7, "white")).toBe(
      "oklch(0.96 0 0)",
    );
  });

  it("goes only as far as needed, and to the end when nothing is enough", () => {
    const next = strengthen("#555555", ["#111111"], 7, "white");
    const ratio = contrastRatio(next, "#111111");
    expect(ratio).toBeGreaterThanOrEqual(7);
    expect(ratio).toBeLessThan(7.6);
    expect(strengthen("#555555", ["#888888"], 21, "black")).toBe("#000000");
  });

  it("leaves a colour it can't read alone", () => {
    expect(strengthen("rebeccapurple", ["#000000"], 7, "white")).toBe(
      "rebeccapurple",
    );
  });
});

describe.each(THEMES.map((theme) => [theme.name, theme] as const))(
  "high contrast %s",
  (_, theme) => {
    const { ui } = highContrast(theme);

    it("has strong text, edges and focus rings", () => {
      for (const surface of TEXT_SURFACES) {
        for (const token of [
          "foreground",
          "mutedForeground",
          "faintForeground",
          "ring",
        ] as const) {
          expect(
            contrastRatio(ui[token], ui[surface]),
            `${token} on ${surface}`,
          ).toBeGreaterThanOrEqual(7);
        }
        expect(contrastRatio(ui.border, ui[surface])).toBeGreaterThanOrEqual(
          HIGH.edge,
        );
      }
    });

    it("keeps the theme's own surfaces", () => {
      for (const surface of SURFACES) {
        expect(ui[surface]).toBe(theme.ui[surface]);
      }
    });
  },
);

it("writes the high contrast tokens next to each theme", () => {
  const css = themesToCss(THEMES);
  for (const { id } of THEMES) {
    expect(css).toContain(`:root[data-theme="${id}"][data-contrast="high"]{`);
  }
});
