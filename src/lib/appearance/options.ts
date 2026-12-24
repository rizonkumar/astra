import { THEMES } from "@/lib/themes";
import type { ThemeKind } from "@/lib/themes";

/**
 * Appearance options beyond the colour theme: fonts, icon theme, text sizes.
 * The CSS values reference the `--font-*` variables next/font sets on <html>
 * (src/app/fonts.ts); fonts other than the defaults load only when chosen.
 */

export interface FontOption {
  id: string;
  label: string;
  /** CSS font-family list; empty for "custom". */
  css: string;
}

export const UI_FONTS = [
  { id: "plex", label: "IBM Plex Sans", css: "var(--font-plex-sans)" },
  { id: "geist", label: "Geist", css: "var(--font-geist)" },
  { id: "inter", label: "Inter", css: "var(--font-inter)" },
  {
    id: "system",
    label: "System UI",
    css: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
  },
  { id: "custom", label: "Custom…", css: "" },
] as const satisfies readonly FontOption[];

export const CODE_FONTS = [
  {
    id: "jetbrains",
    label: "JetBrains Mono",
    css: "var(--font-jetbrains-mono)",
  },
  { id: "geist-mono", label: "Geist Mono", css: "var(--font-geist-mono)" },
  { id: "fira-code", label: "Fira Code", css: "var(--font-fira-code)" },
  { id: "plex-mono", label: "IBM Plex Mono", css: "var(--font-plex-mono)" },
  {
    id: "sf-mono",
    label: "SF Mono / Menlo",
    css: '"SF Mono", SFMono-Regular, ui-monospace, Menlo, Consolas, monospace',
  },
  { id: "cascadia", label: "Cascadia Code", css: "var(--font-cascadia-code)" },
  { id: "custom", label: "Custom…", css: "" },
] as const satisfies readonly FontOption[];

export type UiFontId = (typeof UI_FONTS)[number]["id"];
export type CodeFontId = (typeof CODE_FONTS)[number]["id"];

export const ICON_THEMES = [
  { id: "color", label: "Colour", description: "File-type icons in colour." },
  {
    id: "mono",
    label: "Monochrome",
    description: "The same glyphs in the text colour.",
  },
  {
    id: "minimal",
    label: "Minimal",
    description: "A plain file or folder glyph.",
  },
] as const;

export type IconThemeId = (typeof ICON_THEMES)[number]["id"];

/**
 * Interface size: a CSS zoom on <body>, so px- and rem-sized text, spacing
 * and icons all scale together (steps of one pixel on 16).
 */
export const UI_SIZES = [
  { id: "small", label: "Small", zoom: 0.9375 },
  { id: "default", label: "Default", zoom: 1 },
  { id: "large", label: "Large", zoom: 1.0625 },
] as const;

export type UiSizeId = (typeof UI_SIZES)[number]["id"];

/** How strong borders, quiet text and focus rings are. */
export const CONTRASTS = [
  {
    id: "system",
    label: "System",
    description: "High when your system asks for more contrast.",
  },
  {
    id: "normal",
    label: "Normal",
    description: "The theme as it is, whatever your system asks for.",
  },
  {
    id: "high",
    label: "High",
    description: "Stronger borders, quiet text and focus rings in every theme.",
  },
] as const;

export type ContrastId = (typeof CONTRASTS)[number]["id"];

export const MORE_CONTRAST_QUERY = "(prefers-contrast: more)";

export const LINE_HEIGHT_RANGE = { min: 1.2, max: 2.2, step: 0.1 } as const;

export interface AppearancePreferences {
  /** The theme used when `syncWithOs` is off. */
  colorTheme: string;
  /** Follow the OS light/dark setting with the two preferred themes. */
  syncWithOs: boolean;
  preferredDarkTheme: string;
  preferredLightTheme: string;
  contrast: ContrastId;
  iconTheme: IconThemeId;
  uiFont: UiFontId;
  uiFontCustom: string;
  codeFont: CodeFontId;
  codeFontCustom: string;
  ligatures: boolean;
  editorLineHeight: number;
  uiSize: UiSizeId;
}

export const DEFAULT_APPEARANCE: AppearancePreferences = {
  colorTheme: "flint-dark",
  syncWithOs: false,
  preferredDarkTheme: "flint-dark",
  preferredLightTheme: "flint-light",
  contrast: "system",
  iconTheme: "color",
  uiFont: "plex",
  uiFontCustom: "",
  codeFont: "jetbrains",
  codeFontCustom: "",
  ligatures: true,
  editorLineHeight: 1.6,
  uiSize: "default",
};

export const APPEARANCE_STORAGE_KEY = "flint-appearance";

/** Everything the pre-paint script needs, as plain JSON. */
export interface AppearanceConfig {
  key: string;
  defaults: AppearancePreferences;
  kinds: Record<string, ThemeKind>;
  uiFonts: Record<string, string>;
  codeFonts: Record<string, string>;
  sizes: Record<string, number>;
  iconThemes: string[];
  moreContrast: string;
  lineHeight: { min: number; max: number };
}

const toRecord = <T extends { id: string }, V>(
  list: readonly T[],
  value: (item: T) => V,
) => Object.fromEntries(list.map((item) => [item.id, value(item)]));

export const APPEARANCE_CONFIG: AppearanceConfig = {
  key: APPEARANCE_STORAGE_KEY,
  defaults: DEFAULT_APPEARANCE,
  kinds: toRecord(THEMES, (theme) => theme.kind),
  uiFonts: toRecord(UI_FONTS, (font) => font.css),
  codeFonts: toRecord(CODE_FONTS, (font) => font.css),
  sizes: toRecord(UI_SIZES, (size) => size.zoom),
  iconThemes: ICON_THEMES.map((theme) => theme.id),
  moreContrast: MORE_CONTRAST_QUERY,
  lineHeight: { min: LINE_HEIGHT_RANGE.min, max: LINE_HEIGHT_RANGE.max },
};
