import { applyAppearance } from "./apply";
import { APPEARANCE_CONFIG } from "./options";

/**
 * The pre-paint script for <head>: applies the saved theme, fonts and sizes
 * before the first paint, so a reload never flashes the default theme.
 */
export const appearanceScript = `try{(${applyAppearance.toString()})(${JSON.stringify(
  APPEARANCE_CONFIG,
).replace(/</g, "\\u003c")},null)}catch(e){}`;
