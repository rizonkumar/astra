import type { StreamParser } from "@codemirror/language";
import type { Extension } from "@codemirror/state";

/**
 * A language the editor can highlight. Parsers are fetched on first use, so
 * opening a Python file never downloads the TypeScript grammar.
 */
export interface LanguageInfo {
  label: string;
  load: () => Promise<Extension>;
}

const legacy =
  <T>(loadParser: () => Promise<StreamParser<T>>) =>
  async (): Promise<Extension> => {
    const [{ StreamLanguage }, parser] = await Promise.all([
      import("@codemirror/language"),
      loadParser(),
    ]);
    return StreamLanguage.define(parser);
  };

const javascript =
  (config: { typescript?: boolean; jsx?: boolean } = {}) =>
  async (): Promise<Extension> =>
    (await import("@codemirror/lang-javascript")).javascript(config);

const html = async (): Promise<Extension> =>
  (await import("@codemirror/lang-html")).html();
const css = async (): Promise<Extension> =>
  (await import("@codemirror/lang-css")).css();
const json = async (): Promise<Extension> =>
  (await import("@codemirror/lang-json")).json();
const markdown = async (): Promise<Extension> =>
  (await import("@codemirror/lang-markdown")).markdown();
const python = async (): Promise<Extension> =>
  (await import("@codemirror/lang-python")).python();
const yaml = async (): Promise<Extension> =>
  (await import("@codemirror/lang-yaml")).yaml();

const toml = legacy(
  async () => (await import("@codemirror/legacy-modes/mode/toml")).toml,
);
const shell = legacy(
  async () => (await import("@codemirror/legacy-modes/mode/shell")).shell,
);
const sql = legacy(
  async () => (await import("@codemirror/legacy-modes/mode/sql")).standardSQL,
);
const rust = legacy(
  async () => (await import("@codemirror/legacy-modes/mode/rust")).rust,
);
const go = legacy(
  async () => (await import("@codemirror/legacy-modes/mode/go")).go,
);
const java = legacy(
  async () => (await import("@codemirror/legacy-modes/mode/clike")).java,
);
const kotlin = legacy(
  async () => (await import("@codemirror/legacy-modes/mode/clike")).kotlin,
);
const c = legacy(
  async () => (await import("@codemirror/legacy-modes/mode/clike")).c,
);
const cpp = legacy(
  async () => (await import("@codemirror/legacy-modes/mode/clike")).cpp,
);
const scss = legacy(
  async () => (await import("@codemirror/legacy-modes/mode/css")).sCSS,
);
const less = legacy(
  async () => (await import("@codemirror/legacy-modes/mode/css")).less,
);
const dockerFile = legacy(
  async () =>
    (await import("@codemirror/legacy-modes/mode/dockerfile")).dockerFile,
);

const PLAIN_TEXT: LanguageInfo = {
  label: "Plain Text",
  load: async () => [],
};

const BY_EXTENSION: Record<string, LanguageInfo> = {
  // Many React projects have JSX in .js files; nothing else reads differently.
  js: { label: "JavaScript", load: javascript({ jsx: true }) },
  mjs: { label: "JavaScript", load: javascript({ jsx: true }) },
  cjs: { label: "JavaScript", load: javascript({ jsx: true }) },
  jsx: { label: "JavaScript JSX", load: javascript({ jsx: true }) },
  ts: { label: "TypeScript", load: javascript({ typescript: true }) },
  mts: { label: "TypeScript", load: javascript({ typescript: true }) },
  tsx: {
    label: "TypeScript JSX",
    load: javascript({ typescript: true, jsx: true }),
  },
  html: { label: "HTML", load: html },
  htm: { label: "HTML", load: html },
  svg: { label: "SVG", load: html },
  css: { label: "CSS", load: css },
  scss: { label: "SCSS", load: scss },
  less: { label: "Less", load: less },
  json: { label: "JSON", load: json },
  jsonc: { label: "JSON", load: json },
  md: { label: "Markdown", load: markdown },
  mdx: { label: "MDX", load: markdown },
  py: { label: "Python", load: python },
  yml: { label: "YAML", load: yaml },
  yaml: { label: "YAML", load: yaml },
  toml: { label: "TOML", load: toml },
  sh: { label: "Shell", load: shell },
  bash: { label: "Shell", load: shell },
  zsh: { label: "Shell", load: shell },
  sql: { label: "SQL", load: sql },
  rs: { label: "Rust", load: rust },
  go: { label: "Go", load: go },
  java: { label: "Java", load: java },
  kt: { label: "Kotlin", load: kotlin },
  c: { label: "C", load: c },
  h: { label: "C", load: c },
  cpp: { label: "C++", load: cpp },
  hpp: { label: "C++", load: cpp },
};

const BY_FILENAME: Record<string, LanguageInfo> = {
  dockerfile: { label: "Dockerfile", load: dockerFile },
  ".env": { label: "Shell", load: shell },
  ".bashrc": { label: "Shell", load: shell },
  ".zshrc": { label: "Shell", load: shell },
};

export const getLanguage = (fileName: string): LanguageInfo => {
  const lower = fileName.toLowerCase();
  const byName = BY_FILENAME[lower];
  if (byName) return byName;
  const dot = lower.lastIndexOf(".");
  if (dot <= 0) return PLAIN_TEXT;
  return BY_EXTENSION[lower.slice(dot + 1)] ?? PLAIN_TEXT;
};

const loaded = new Map<LanguageInfo, Extension>();
const pending = new Map<LanguageInfo, Promise<Extension>>();

/** The language's extension if it has already been fetched, so a view can start highlighted. */
export const getLoadedLanguage = (language: LanguageInfo) =>
  loaded.get(language);

/**
 * Fetches the language's parser once and caches the extension. A failed chunk
 * load falls back to plain text and is retried on the next request.
 */
export const loadLanguage = (language: LanguageInfo): Promise<Extension> => {
  const cached = loaded.get(language);
  if (cached) return Promise.resolve(cached);
  let request = pending.get(language);
  if (!request) {
    request = language.load().then(
      (extension) => {
        loaded.set(language, extension);
        pending.delete(language);
        return extension;
      },
      (error: unknown) => {
        if (process.env.NODE_ENV !== "production") {
          console.warn(`Could not load the ${language.label} grammar`, error);
        }
        pending.delete(language);
        return [];
      },
    );
    pending.set(language, request);
  }
  return request;
};
