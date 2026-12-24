/**
 * High contrast for any theme: its own colours, moved towards white (dark
 * themes) or black (light ones) only as far as each has to go. Quiet fills get
 * a clearer step, so an active row is still seen without a line around it.
 *
 * No `@/` imports: the contrast check script loads it directly.
 */
import { contrastRatio, parseColor } from "./contrast";
import type { ThemeDefinition, ThemeSyntax, ThemeUi } from "./types";

type Token = keyof ThemeUi;

/** What text and edges sit on. */
export const SURFACES = [
  "background",
  "sidebar",
  "card",
  "popover",
] as const satisfies readonly Token[];

/** Every surface text can be on, with the fills. */
export const TEXT_SURFACES = [
  ...SURFACES,
  "muted",
  "secondary",
  "message",
] as const satisfies readonly Token[];

/** The least contrast each kind of thing has (WCAG AAA for text). */
export const HIGH = {
  foreground: 12,
  text: 7,
  edge: 3,
  ring: 7,
  syntax: 7,
  fill: 1.25,
} as const;

const STEPS = 100;

const toHex = (channels: readonly number[]) =>
  `#${channels
    .map((channel) =>
      Math.round(channel * 255)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;

/**
 * `color` moved towards `end` until it has `minimum` contrast with every one
 * of `against`; all the way when nothing less does.
 */
export const strengthen = (
  color: string,
  against: readonly string[],
  minimum: number,
  end: "white" | "black",
) => {
  const from = parseColor(color);
  if (!from) return color;
  const target = end === "white" ? 1 : 0;
  for (let step = 0; step <= STEPS; step += 1) {
    const share = step / STEPS;
    const next =
      step === 0
        ? color
        : toHex(from.map((value) => value + (target - value) * share));
    if (against.every((other) => contrastRatio(next, other) >= minimum)) {
      return next;
    }
  }
  return end === "white" ? "#ffffff" : "#000000";
};

/** Black or white, whichever reads better on `fill`. */
const textOn = (fill: string) =>
  contrastRatio("#ffffff", fill) >= contrastRatio("#000000", fill)
    ? "#ffffff"
    : "#000000";

/** The theme's tokens and syntax colours in high contrast. */
export const highContrast = ({
  kind,
  ui,
  syntax,
}: ThemeDefinition): { ui: ThemeUi; syntax: ThemeSyntax } => {
  const end = kind === "dark" ? "white" : "black";
  const surfaces = SURFACES.map((token) => ui[token]);

  const fill = (color: string) => strengthen(color, surfaces, HIGH.fill, end);
  const fills = {
    muted: fill(ui.muted),
    secondary: fill(ui.secondary),
    message: fill(ui.message),
  };
  const everywhere = [...surfaces, ...Object.values(fills)];

  const text = (color: string, minimum: number = HIGH.text) =>
    strengthen(color, everywhere, minimum, end);
  /** Text on a coloured button: the theme's own while it is strong enough. */
  const on = (label: string, button: string) =>
    contrastRatio(label, button) >= HIGH.text ? label : textOn(button);

  const primary = text(ui.primary);
  const ai = text(ui.ai);
  const destructive = text(ui.destructive);

  return {
    ui: {
      ...ui,
      ...fills,
      foreground: text(ui.foreground, HIGH.foreground),
      mutedForeground: text(ui.mutedForeground),
      faintForeground: text(ui.faintForeground),
      border: text(ui.border, HIGH.edge),
      input: text(ui.input, HIGH.edge),
      ring: text(ui.ring, HIGH.ring),
      primary,
      primaryForeground: on(ui.primaryForeground, primary),
      ai,
      aiForeground: on(ui.aiForeground, ai),
      destructive,
      destructiveForeground: on(ui.destructiveForeground, destructive),
      success: text(ui.success),
      warning: text(ui.warning),
      diffAdd: text(ui.diffAdd),
      diffDel: text(ui.diffDel),
    },
    syntax: Object.fromEntries(
      Object.entries(syntax).map(([role, color]) => [
        role,
        strengthen(color, [ui.background, ui.card], HIGH.syntax, end),
      ]),
    ) as unknown as ThemeSyntax,
  };
};
