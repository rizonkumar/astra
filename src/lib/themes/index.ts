import { catppuccinLatte, catppuccinMocha } from "./palettes/catppuccin";
import { dracula } from "./palettes/dracula";
import { flintDark, flintLight } from "./palettes/flint";
import { githubDark, githubLight } from "./palettes/github";
import { monokai } from "./palettes/monokai";
import { nightOwl } from "./palettes/night-owl";
import { nord } from "./palettes/nord";
import { oneDark } from "./palettes/one-dark";
import { rosePine } from "./palettes/rose-pine";
import { solarizedDark, solarizedLight } from "./palettes/solarized";
import { tokyoNight } from "./palettes/tokyo-night";
import type { ThemeDefinition, ThemeKind } from "./types";

export type {
  ThemeAnsi,
  ThemeDefinition,
  ThemeKind,
  ThemeSyntax,
  ThemeUi,
} from "./types";

/** Every theme, in gallery order. Flint's own two come first. */
export const THEMES: readonly ThemeDefinition[] = [
  flintDark,
  flintLight,
  githubDark,
  githubLight,
  oneDark,
  dracula,
  nord,
  solarizedDark,
  solarizedLight,
  tokyoNight,
  catppuccinMocha,
  catppuccinLatte,
  monokai,
  nightOwl,
  rosePine,
];

export const DEFAULT_DARK_THEME = flintDark.id;
export const DEFAULT_LIGHT_THEME = flintLight.id;

const BY_ID = new Map(THEMES.map((theme) => [theme.id, theme]));

export const isThemeId = (id: unknown): id is string =>
  typeof id === "string" && BY_ID.has(id);

/** The theme with this id, or Flint Dark. */
export const getTheme = (id: string | null | undefined): ThemeDefinition =>
  (id && BY_ID.get(id)) || flintDark;

export const themesOfKind = (kind: ThemeKind) =>
  THEMES.filter((theme) => theme.kind === kind);
