import type { ThemeDefinition } from "./types";

const kebab = (key: string) =>
  key.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);

const declarations = (
  prefix: string,
  values: Record<string, string>,
): string[] =>
  Object.entries(values).map(
    ([key, value]) => `${prefix}${kebab(key)}:${value};`,
  );

/**
 * Values are interpolated as-is, which is safe because themes are static
 * palettes in this repo. If themes ever become user-supplied, validate every
 * colour (and the id) before it reaches here.
 *
 * One theme as CSS custom properties on `:root[data-theme="…"]`. The UI keys
 * become the app tokens (`background` → `--background`), syntax keys become
 * `--syn-*` and ANSI keys `--ansi-*`. Tokens that are plain aliases in
 * globals.css (card-foreground, sidebar-primary, …) follow on their own.
 */
export const themeToCss = (theme: ThemeDefinition) =>
  [
    `:root[data-theme="${theme.id}"]{`,
    `color-scheme:${theme.kind};`,
    ...declarations("--", { ...theme.ui }),
    ...declarations("--syn-", { ...theme.syntax }),
    ...declarations("--ansi-", { ...theme.ansi }),
    "}",
  ].join("");

export const themesToCss = (themes: readonly ThemeDefinition[]) =>
  themes.map(themeToCss).join("\n");
