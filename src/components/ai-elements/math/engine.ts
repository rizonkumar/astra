/** What a page needs to show formulas. Loaded with the first one. */
import "katex/dist/katex.min.css";

import { copyFormulasAsSource } from "./copy-math";
import { renderMath } from "./render-math";

const FONTS = ["1em KaTeX_Main", "italic 1em KaTeX_Math"];
const FONT_WAIT_MS = 1_500;

/** Once the fonts nearly every formula uses are there, so none jumps. */
export const startMath = async () => {
  copyFormulasAsSource();
  await Promise.race([
    Promise.allSettled(FONTS.map((font) => document.fonts.load(font))),
    new Promise((resolve) => window.setTimeout(resolve, FONT_WAIT_MS)),
  ]);
  return renderMath;
};
