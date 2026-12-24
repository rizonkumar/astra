/**
 * Dev check: every colour theme keeps WCAG AA contrast for UI text and focus
 * rings, and AAA text with visible edges in high contrast. Run with `npm run check:themes`. Exits 1 on a failure; syntax colours
 * below 3:1 are listed as notes (they follow each theme's published palette).
 */
import { contrastRatio } from "../src/lib/themes/contrast";
import {
  HIGH,
  highContrast,
  SURFACES,
  TEXT_SURFACES as ALL_SURFACES,
} from "../src/lib/themes/high-contrast";
import { THEMES } from "../src/lib/themes/index";
import type { ThemeUi } from "../src/lib/themes/types";

type Surface = keyof ThemeUi;

const TEXT_SURFACES: Surface[] = [
  "background",
  "sidebar",
  "card",
  "popover",
  "muted",
];

/** [text token, surfaces it sits on, minimum ratio] */
const RULES: [Surface, Surface[], number][] = [
  ["foreground", [...TEXT_SURFACES, "message", "secondary"], 4.5],
  ["mutedForeground", TEXT_SURFACES, 4.5],
  ["faintForeground", TEXT_SURFACES, 4.5],
  ["primaryForeground", ["primary"], 4.5],
  ["aiForeground", ["ai"], 4.5],
  ["destructiveForeground", ["destructive"], 4.5],
  ["ai", ["background", "sidebar", "card"], 4.5],
  ["destructive", ["background", "card"], 4.5],
  ["success", ["background", "card"], 4.5],
  ["warning", ["background", "card"], 4.5],
  ["diffAdd", ["background", "sidebar", "card"], 4.5],
  ["diffDel", ["background", "sidebar", "card"], 4.5],
  // Focus ring and the primary button edge are non-text UI: 3:1.
  ["ring", ["background", "sidebar", "card", "popover"], 3],
];

/** The same for high contrast: AAA text, and edges that can be seen. */
const HIGH_RULES: [Surface, readonly Surface[], number][] = [
  ...(
    [
      "foreground",
      "mutedForeground",
      "faintForeground",
      "ai",
      "destructive",
      "success",
      "warning",
      "diffAdd",
      "diffDel",
    ] as const
  ).map((token): [Surface, readonly Surface[], number] => [
    token,
    ALL_SURFACES,
    HIGH.text,
  ]),
  ["primaryForeground", ["primary"], HIGH.text],
  ["aiForeground", ["ai"], HIGH.text],
  ["destructiveForeground", ["destructive"], HIGH.text],
  ["ring", ALL_SURFACES, HIGH.ring],
  ["border", ALL_SURFACES, HIGH.edge],
  ["input", ALL_SURFACES, HIGH.edge],
  // The fill of an active row.
  ["muted", SURFACES, HIGH.fill],
  ["secondary", SURFACES, HIGH.fill],
];

const check = (
  ui: ThemeUi,
  rules: readonly [Surface, readonly Surface[], number][],
) =>
  rules.flatMap(([token, surfaces, minimum]) =>
    surfaces.flatMap((surface) => {
      const ratio = contrastRatio(ui[token], ui[surface]);
      return ratio >= minimum
        ? []
        : [`${token} on ${surface}: ${ratio.toFixed(2)} (needs ${minimum})`];
    }),
  );

let failures = 0;
const notes: string[] = [];

for (const theme of THEMES) {
  const high = highContrast(theme);
  const problems = [
    ...check(theme.ui, RULES),
    ...check(high.ui, HIGH_RULES).map((problem) => `high contrast, ${problem}`),
    ...Object.entries(high.syntax)
      .filter(
        ([, color]) =>
          !(contrastRatio(color, high.ui.background) >= HIGH.syntax),
      )
      .map(([role]) => `high contrast, syntax ${role} below ${HIGH.syntax}`),
  ];
  for (const [role, color] of Object.entries(theme.syntax)) {
    const ratio = contrastRatio(color, theme.ui.background);
    if (ratio < 3)
      notes.push(`${theme.name}: syntax ${role} ${ratio.toFixed(2)}`);
  }
  failures += problems.length;
  console.log(
    `${problems.length ? "✗" : "✓"} ${theme.name}${problems.length ? "" : " — AA, high contrast AAA"}`,
  );
  for (const problem of problems) console.log(`    ${problem}`);
}

if (notes.length) {
  console.log("\nNotes (syntax below 3:1 on the canvas, as published):");
  for (const note of notes) console.log(`    ${note}`);
}

if (failures) {
  console.log(`\n${failures} contrast failure(s).`);
  process.exit(1);
}
