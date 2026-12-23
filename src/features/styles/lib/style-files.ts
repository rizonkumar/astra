import type { StyleText } from "./protocol";

export const isCssFile = (path: string) => /\.css$/i.test(path);
export const isHtmlFile = (path: string) => /\.(?:html?|svg)$/i.test(path);

/** Files whose class names can be Tailwind's. */
export const hasClasses = (path: string) =>
  isCssFile(path) || isHtmlFile(path) || /\.(?:[cm]?[jt]s|[jt]sx)$/i.test(path);

/**
 * How a project uses Tailwind: its CSS configures it ("css", version 4),
 * a file Flint doesn't run does ("config", version 3), or not at all.
 */
export type TailwindSetup = "css" | "config" | null;

const TAILWIND_IMPORT = /@import\s+["']tailwindcss(?:\/[\w.-]+)?["']/;
const TAILWIND_LAYERS = /@tailwind\s+(?:base|components|utilities)/;

export const isTailwindEntry = (css: string) => TAILWIND_IMPORT.test(css);

const versionIn = (packageJson: string) => {
  try {
    const { dependencies, devDependencies } = JSON.parse(packageJson) as Record<
      string,
      Record<string, string> | undefined
    >;
    return dependencies?.tailwindcss ?? devDependencies?.tailwindcss ?? null;
  } catch {
    return null;
  }
};

/** Reads the setup from the project's CSS, HTML and package.json files. */
export const findTailwind = (files: StyleText[]): TailwindSetup => {
  const css = files.filter(({ path }) => isCssFile(path));
  if (css.some(({ text }) => isTailwindEntry(text))) return "css";
  if (css.some(({ text }) => TAILWIND_LAYERS.test(text))) return "config";
  for (const { path, text } of files) {
    if (!isHtmlFile(path)) continue;
    if (text.includes("@tailwindcss/browser")) return "css";
    if (text.includes("cdn.tailwindcss.com")) return "config";
  }
  for (const { path, text } of files) {
    if (!/(?:^|\/)package\.json$/.test(path)) continue;
    const version = versionIn(text);
    if (version) return /^\D*[0-3]\b/.test(version) ? "config" : "css";
  }
  return null;
};
