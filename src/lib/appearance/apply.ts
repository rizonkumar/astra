import type { AppearanceConfig, AppearancePreferences } from "./options";

/**
 * Writes appearance preferences onto <html>: `data-theme`, the `dark`/`light`
 * class, `data-contrast`, `data-icon-theme` and the font and size variables. Returns the theme
 * id it applied.
 *
 * It runs twice: serialised with `toString()` into the pre-paint script in
 * <head> (with `state` null, so it reads localStorage itself), and from the
 * appearance controller after every change. Keep it self-contained: no
 * imports, outer references or syntax that compiles to helpers (spread, async).
 */
export function applyAppearance(
  config: AppearanceConfig,
  state: Partial<AppearancePreferences> | null,
  previewTheme?: string | null,
): string {
  const prefs: Partial<AppearancePreferences> = {};
  let stored: Partial<AppearancePreferences> | null = state;
  if (!stored) {
    try {
      const raw = localStorage.getItem(config.key);
      if (raw) stored = (JSON.parse(raw) || {}).state || null;
      if (!stored) {
        // Carry over the old next-themes choice (dark / light / system).
        const legacy = localStorage.getItem("theme");
        if (legacy === "light") stored = { colorTheme: "flint-light" };
        else if (legacy === "system") stored = { syncWithOs: true };
      }
    } catch {
      stored = null;
    }
  }
  let key: keyof AppearancePreferences;
  for (key in config.defaults) {
    const value = stored ? stored[key] : undefined;
    (prefs as Record<string, unknown>)[key] =
      value === undefined || value === null ? config.defaults[key] : value;
  }

  const valid = function (id: unknown, fallback: string) {
    return typeof id === "string" && config.kinds[id] ? id : fallback;
  };
  let theme = valid(prefs.colorTheme, config.defaults.colorTheme);
  if (prefs.syncWithOs) {
    const dark =
      typeof matchMedia === "function" &&
      matchMedia("(prefers-color-scheme: dark)").matches;
    theme = dark
      ? valid(prefs.preferredDarkTheme, config.defaults.preferredDarkTheme)
      : valid(prefs.preferredLightTheme, config.defaults.preferredLightTheme);
  }
  if (previewTheme && config.kinds[previewTheme]) theme = previewTheme;
  const kind = config.kinds[theme];

  const root = document.documentElement;
  root.setAttribute("data-theme", theme);
  root.classList.remove(kind === "dark" ? "light" : "dark");
  root.classList.add(kind);
  root.style.colorScheme = kind;
  // Anything but "normal" and "high" follows the system.
  const high =
    prefs.contrast === "high" ||
    (prefs.contrast !== "normal" &&
      typeof matchMedia === "function" &&
      matchMedia(config.moreContrast).matches);
  root.setAttribute("data-contrast", high ? "high" : "normal");
  root.setAttribute(
    "data-icon-theme",
    config.iconThemes.indexOf(String(prefs.iconTheme)) >= 0
      ? String(prefs.iconTheme)
      : config.defaults.iconTheme,
  );

  // A custom family is kept to characters a font name can use, then quoted
  // ahead of the default so a missing font falls back cleanly.
  const family = function (
    fonts: Record<string, string>,
    id: unknown,
    custom: unknown,
    fallbackId: string,
  ) {
    const fallback = fonts[fallbackId];
    if (id === "custom") {
      const name = String(custom || "")
        .replace(/["'\\;{}()<>\u0000-\u001f]/g, "")
        .trim()
        .slice(0, 64);
      return name ? '"' + name + '", ' + fallback : fallback;
    }
    return (typeof id === "string" && fonts[id]) || fallback;
  };
  const style = root.style;
  style.setProperty(
    "--ui-font",
    family(
      config.uiFonts,
      prefs.uiFont,
      prefs.uiFontCustom,
      config.defaults.uiFont,
    ),
  );
  style.setProperty(
    "--code-font",
    family(
      config.codeFonts,
      prefs.codeFont,
      prefs.codeFontCustom,
      config.defaults.codeFont,
    ),
  );
  style.setProperty(
    "--code-ligatures",
    prefs.ligatures ? "contextual" : "none",
  );
  style.setProperty(
    "--code-font-features",
    prefs.ligatures ? "normal" : '"liga" 0, "calt" 0',
  );
  // Stored values are untrusted: only a number inside the slider's range is used.
  const lineHeight = Number(prefs.editorLineHeight);
  style.setProperty(
    "--editor-line-height",
    String(
      lineHeight >= config.lineHeight.min && lineHeight <= config.lineHeight.max
        ? lineHeight
        : config.defaults.editorLineHeight,
    ),
  );
  const zoom = config.sizes[String(prefs.uiSize)];
  if (zoom && zoom !== 1) style.setProperty("--ui-zoom", String(zoom));
  else style.removeProperty("--ui-zoom");
  return theme;
}
