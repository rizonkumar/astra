import type { ThemeValue } from "@/features/styles/lib/protocol";

import { readRules } from "./css";
import { isSafeValue, type StyleValue } from "./types";
import type { ProjectFiles } from "./usages";

export interface Swatch {
  /** "brand" or "--accent": shown, and what goes into the code. */
  name: string;
  value: StyleValue;
}

export interface Swatches {
  /** The colours the project defines. */
  own: Swatch[];
  /** Tailwind's own palette. */
  palette: Swatch[];
}

export const NO_SWATCHES: Swatches = { own: [], palette: [] };

/** What a var() without a chain of its own stands for. */
const resolve = (
  css: string,
  variables: Map<string, string>,
  depth = 0,
): string => {
  const name = /^var\((--[\w-]+)\)$/.exec(css)?.[1];
  const found = name && variables.get(name);
  return found && depth < 8 ? resolve(found, variables, depth + 1) : css;
};

/** The colours the project's stylesheets keep in variables on the page. */
export const cssSwatches = (files: ProjectFiles): Swatch[] => {
  const variables = new Map<string, string>();
  for (const [path, text] of files) {
    if (!/\.css$/i.test(path) || path.includes("node_modules/")) continue;
    for (const { selector, declarations } of readRules(text)) {
      if (
        !selector
          .split(",")
          .some((part) => /^(?::root|html)$/.test(part.trim()))
      )
        continue;
      for (const { name, value } of declarations) {
        if (/^--[\w-]+$/.test(name))
          variables.set(name, text.slice(value.from, value.to).trim());
      }
    }
  }
  return [...variables].flatMap(([name, value]) => {
    const css = resolve(value, variables);
    // A word can be anything, e.g. a font's name.
    if (/^[a-z]+$/i.test(css) || css.startsWith("var(")) return [];
    if (!isSafeValue("color", css)) return [];
    return [{ name, value: { css, token: name, live: `var(${name})` } }];
  });
};

export const themeSwatches = (colors: ThemeValue[]): Swatches => {
  const swatch = ({ name, css, live }: ThemeValue): Swatch => ({
    name,
    value: { css, token: name, live },
  });
  const plain = colors.filter(({ css }) => isSafeValue("color", css));
  return {
    own: plain.filter(({ own }) => own).map(swatch),
    palette: plain.filter(({ own }) => !own).map(swatch),
  };
};

/** What a project offers: its theme, its CSS variables, Tailwind's palette. */
export const projectSwatches = (
  files: ProjectFiles,
  theme: ThemeValue[],
): Swatches => {
  const swatches = themeSwatches(theme);
  // Variables the theme has no class for.
  const variables = cssSwatches(files).filter(
    ({ value }) =>
      !swatches.own.some((swatch) => swatch.value.css === value.css),
  );
  return { ...swatches, own: [...swatches.own, ...variables] };
};
