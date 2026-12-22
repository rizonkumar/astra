import type { Options } from "prettier";

/**
 * The options a project can set. Plugins are left out: they are code from
 * the project's packages, which the editor doesn't load.
 */
const OPTION_TYPES: Record<string, "number" | "boolean" | "string"> = {
  printWidth: "number",
  tabWidth: "number",
  useTabs: "boolean",
  semi: "boolean",
  singleQuote: "boolean",
  jsxSingleQuote: "boolean",
  bracketSpacing: "boolean",
  bracketSameLine: "boolean",
  objectWrap: "string",
  quoteProps: "string",
  trailingComma: "string",
  arrowParens: "string",
  proseWrap: "string",
  htmlWhitespaceSensitivity: "string",
  vueIndentScriptAndStyle: "boolean",
  singleAttributePerLine: "boolean",
  experimentalTernaries: "boolean",
  experimentalOperatorPosition: "string",
  embeddedLanguageFormatting: "string",
};

/** Values of a flat YAML file: "semi: false". Nested keys are skipped. */
const parseFlatYaml = (text: string) => {
  const values: Record<string, unknown> = {};
  for (const line of text.split(/\r?\n/)) {
    const match = /^(\w+):\s*([^#]*?)\s*(?:#.*)?$/.exec(line);
    if (!match || !match[2]) continue;
    const value = match[2].replace(/^(["'])(.*)\1$/, "$2");
    if (value === "true" || value === "false") {
      values[match[1]] = value === "true";
    } else {
      values[match[1]] = /^\d+$/.test(value) ? Number(value) : value;
    }
  }
  return values;
};

/** Options from a config file's text; null when it can't be read. */
export const parsePrettierConfig = (
  name: string,
  text: string,
): Options | null => {
  let source: unknown;
  try {
    source = JSON.parse(text);
    if (name === "package.json") {
      source = (source as { prettier?: unknown }).prettier;
    }
  } catch {
    if (name === "package.json" || text.trimStart().startsWith("{")) {
      return null;
    }
    source = parseFlatYaml(text);
  }
  if (!source || typeof source !== "object") return null;
  return Object.fromEntries(
    Object.entries(source).filter(
      ([key, value]) => typeof value === OPTION_TYPES[key],
    ),
  );
};
