/**
 * Dev check: every colour theme keeps WCAG AA contrast for UI text and focus
 * rings. Run with `npm run check:themes`. Exits 1 on a failure; syntax colours
 * below 3:1 are listed as notes (they follow each theme's published palette).
 */
import { contrastRatio } from "../src/lib/themes/contrast";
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

let failures = 0;
const notes: string[] = [];

for (const theme of THEMES) {
  const problems: string[] = [];
  for (const [token, surfaces, minimum] of RULES) {
    for (const surface of surfaces) {
      const ratio = contrastRatio(theme.ui[token], theme.ui[surface]);
      if (!(ratio >= minimum)) {
        problems.push(
          `${token} on ${surface}: ${ratio.toFixed(2)} (needs ${minimum})`,
        );
      }
    }
  }
  for (const [role, color] of Object.entries(theme.syntax)) {
    const ratio = contrastRatio(color, theme.ui.background);
    if (ratio < 3)
      notes.push(`${theme.name}: syntax ${role} ${ratio.toFixed(2)}`);
  }
  failures += problems.length;
  console.log(
    `${problems.length ? "✗" : "✓"} ${theme.name}${problems.length ? "" : " — AA"}`,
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
