import type { Options, Plugin } from "prettier";

type LoadPlugin = () => Promise<unknown>;

const estree: LoadPlugin = () => import("prettier/plugins/estree");
const babel: LoadPlugin = () => import("prettier/plugins/babel");
const typescript: LoadPlugin = () => import("prettier/plugins/typescript");
const postcss: LoadPlugin = () => import("prettier/plugins/postcss");
const html: LoadPlugin = () => import("prettier/plugins/html");
const markdown: LoadPlugin = () => import("prettier/plugins/markdown");
const yaml: LoadPlugin = () => import("prettier/plugins/yaml");
const graphql: LoadPlugin = () => import("prettier/plugins/graphql");

interface Formatter {
  parser: string;
  plugins: LoadPlugin[];
}

const JS: Formatter = { parser: "babel", plugins: [babel, estree] };
const TS: Formatter = { parser: "typescript", plugins: [typescript, estree] };
const JSON_FILE: Formatter = { parser: "json", plugins: [babel, estree] };
/** Languages that hold scripts and styles format those too. */
const embedding = (parser: string, own: LoadPlugin): Formatter => ({
  parser,
  plugins: [own, babel, estree, typescript, postcss],
});

const BY_EXTENSION: Record<string, Formatter> = {
  js: JS,
  jsx: JS,
  mjs: JS,
  cjs: JS,
  ts: TS,
  tsx: TS,
  mts: TS,
  cts: TS,
  json: JSON_FILE,
  jsonc: { ...JSON_FILE, parser: "jsonc" },
  json5: { ...JSON_FILE, parser: "json5" },
  css: { parser: "css", plugins: [postcss] },
  scss: { parser: "scss", plugins: [postcss] },
  less: { parser: "less", plugins: [postcss] },
  html: embedding("html", html),
  vue: embedding("vue", html),
  md: embedding("markdown", markdown),
  mdx: embedding("mdx", markdown),
  yml: { parser: "yaml", plugins: [yaml] },
  yaml: { parser: "yaml", plugins: [yaml] },
  graphql: { parser: "graphql", plugins: [graphql] },
  gql: { parser: "graphql", plugins: [graphql] },
};

const LOCK_FILES = /^(?:package-lock\.json|pnpm-lock\.yaml|composer\.lock)$/;

const formatterFor = (path: string): Formatter | undefined => {
  const name = path.split("/").pop() ?? path;
  if (LOCK_FILES.test(name)) return undefined;
  if (name === ".prettierrc") return JSON_FILE;
  return BY_EXTENSION[name.split(".").pop()?.toLowerCase() ?? ""];
};

/** Whether Prettier knows the file's language. */
export const canFormat = (path: string) => formatterFor(path) !== undefined;

/**
 * Formats `text` as the file at `path`, keeping track of the cursor. Prettier
 * and the language's parser load on first use. Throws on a syntax error.
 */
export const formatText = async (
  path: string,
  text: string,
  cursorOffset: number,
  options: Options,
) => {
  const formatter = formatterFor(path);
  if (!formatter) return null;
  const [{ formatWithCursor }, ...plugins] = await Promise.all([
    import("prettier/standalone"),
    ...formatter.plugins.map((load) => load()),
  ]);
  return await formatWithCursor(text, {
    ...options,
    parser: formatter.parser,
    plugins: plugins as Plugin[],
    filepath: path,
    // The editor's text always uses \n; the file's own endings are restored on save.
    endOfLine: "lf",
    cursorOffset,
  });
};

/** The one changed span between two texts, so marks outside it stay put. */
export const changedSpan = (before: string, after: string) => {
  if (before === after) return null;
  const shorter = Math.min(before.length, after.length);
  let from = 0;
  while (from < shorter && before[from] === after[from]) from++;
  let end = 0;
  while (
    end < shorter - from &&
    before[before.length - 1 - end] === after[after.length - 1 - end]
  ) {
    end++;
  }
  return {
    from,
    to: before.length - end,
    insert: after.slice(from, after.length - end),
  };
};
