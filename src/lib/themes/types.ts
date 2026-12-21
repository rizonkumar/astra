/**
 * A colour theme: the app's UI tokens, the CodeMirror syntax palette and the
 * terminal's 16 ANSI colours. Values are any CSS colour (hex or oklch).
 *
 * Keep this module free of `@/` imports: the contrast check script loads it
 * directly with jiti.
 */

export type ThemeKind = "dark" | "light";

/** UI tokens, written to the matching `--kebab-case` CSS variables. */
export interface ThemeUi {
  /** Canvas: editor, page ground. */
  background: string;
  /** Primary text. */
  foreground: string;
  /** Panel: side panels, navbars. */
  sidebar: string;
  /** Raised: cards, composer, tiles. */
  card: string;
  /** Overlay: menus, dialogs, toasts. */
  popover: string;
  /** Hover fills, input background, active rows. */
  muted: string;
  /** Secondary text. */
  mutedForeground: string;
  /** Tertiary text: meta, counts, hints. */
  faintForeground: string;
  /** Secondary buttons. */
  secondary: string;
  border: string;
  input: string;
  /** Primary buttons. */
  primary: string;
  primaryForeground: string;
  /** Focus outline. */
  ring: string;
  /** AI-authored content tint. */
  ai: string;
  aiForeground: string;
  success: string;
  warning: string;
  destructive: string;
  destructiveForeground: string;
  /** The user's chat bubble. */
  message: string;
  /** Line counts (+12 −3). */
  diffAdd: string;
  diffDel: string;
}

/** Syntax roles, written to `--syn-*` and read by the one CodeMirror highlight style. */
export interface ThemeSyntax {
  keyword: string;
  string: string;
  number: string;
  function: string;
  type: string;
  property: string;
  variable: string;
  comment: string;
  tag: string;
  attribute: string;
  regexp: string;
  operator: string;
  punctuation: string;
}

export interface ThemeAnsi {
  black: string;
  red: string;
  green: string;
  yellow: string;
  blue: string;
  magenta: string;
  cyan: string;
  white: string;
  brightBlack: string;
  brightRed: string;
  brightGreen: string;
  brightYellow: string;
  brightBlue: string;
  brightMagenta: string;
  brightCyan: string;
  brightWhite: string;
}

export interface ThemeDefinition {
  /** Stable id, stored in preferences and set as `data-theme` on <html>. */
  id: string;
  /** The name the theme is known by. */
  name: string;
  kind: ThemeKind;
  /** Where the palette comes from (all MIT licensed). */
  source: string;
  ui: ThemeUi;
  syntax: ThemeSyntax;
  ansi: ThemeAnsi;
}
