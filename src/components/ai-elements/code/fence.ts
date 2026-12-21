/**
 * Pure helpers for chat code blocks: the fence's language and file path,
 * language detection, and the collapse rule for long blocks. Kept free of
 * React and CodeMirror so they can be unit tested.
 */

/** A language chat code blocks know: what to show and how to highlight it. */
export interface CodeLanguage {
  /** Canonical id, e.g. "tsx", "sh". */
  id: string;
  /** Shown in the block header. */
  label: string;
  /**
   * A file name the editor's language table (`getLanguage`) maps to the
   * right parser; null for plain text and diffs (tinted line by line).
   */
  fileName: string | null;
}

const lang = (
  id: string,
  label: string,
  fileName: string | null,
): CodeLanguage => ({ id, label, fileName });

const LANGUAGES: Record<string, CodeLanguage> = {
  ts: lang("ts", "ts", "x.ts"),
  tsx: lang("tsx", "tsx", "x.tsx"),
  js: lang("js", "js", "x.js"),
  jsx: lang("jsx", "jsx", "x.jsx"),
  json: lang("json", "json", "x.json"),
  css: lang("css", "css", "x.css"),
  scss: lang("scss", "scss", "x.css"),
  html: lang("html", "html", "x.html"),
  xml: lang("xml", "xml", "x.html"),
  md: lang("md", "markdown", "x.md"),
  python: lang("python", "python", "x.py"),
  sh: lang("sh", "bash", "x.sh"),
  yaml: lang("yaml", "yaml", "x.yaml"),
  sql: lang("sql", "sql", "x.sql"),
  diff: lang("diff", "diff", null),
  go: lang("go", "go", "x.go"),
  rust: lang("rust", "rust", "x.rs"),
  toml: lang("toml", "toml", "x.toml"),
  dockerfile: lang("dockerfile", "dockerfile", "Dockerfile"),
  java: lang("java", "java", "x.java"),
  kotlin: lang("kotlin", "kotlin", "x.kt"),
  c: lang("c", "c", "x.c"),
  cpp: lang("cpp", "c++", "x.cpp"),
};

/** Fence names and file extensions → canonical id. */
const ALIASES: Record<string, string> = {
  ts: "ts",
  typescript: "ts",
  mts: "ts",
  cts: "ts",
  tsx: "tsx",
  js: "js",
  javascript: "js",
  mjs: "js",
  cjs: "js",
  node: "js",
  jsx: "jsx",
  json: "json",
  jsonc: "json",
  json5: "json",
  css: "css",
  scss: "scss",
  sass: "scss",
  less: "scss",
  html: "html",
  htm: "html",
  xml: "xml",
  svg: "xml",
  vue: "html",
  svelte: "html",
  md: "md",
  markdown: "md",
  mdx: "md",
  py: "python",
  python: "python",
  python3: "python",
  sh: "sh",
  bash: "sh",
  zsh: "sh",
  shell: "sh",
  shellscript: "sh",
  console: "sh",
  terminal: "sh",
  yml: "yaml",
  yaml: "yaml",
  sql: "sql",
  postgres: "sql",
  postgresql: "sql",
  mysql: "sql",
  sqlite: "sql",
  diff: "diff",
  patch: "diff",
  go: "go",
  golang: "go",
  rs: "rust",
  rust: "rust",
  toml: "toml",
  dockerfile: "dockerfile",
  docker: "dockerfile",
  java: "java",
  kt: "kotlin",
  kotlin: "kotlin",
  c: "c",
  h: "c",
  cpp: "cpp",
  "c++": "cpp",
  cc: "cpp",
  hpp: "cpp",
};

const PLAIN = new Set(["text", "plaintext", "txt", "plain", "none", "output"]);

/** The language a fence name (or extension) stands for; null when unknown. */
export const resolveLanguage = (name: string | null | undefined) => {
  if (!name) return null;
  const id = ALIASES[name.toLowerCase()];
  return id ? LANGUAGES[id] : null;
};

/** Extensionless file names worth recognising as paths. */
const BARE_FILES = new Set([
  "dockerfile",
  "makefile",
  "procfile",
  "gemfile",
  "rakefile",
  "license",
  "readme",
]);

const PATH_SEGMENT = /^[\w@.+\-[\]()~$]+$/;

/**
 * Whether `text` reads as a project file path: "src/app/page.tsx",
 * "./index.ts", "package.json", "docker/Dockerfile". URLs, words, globs and
 * versions ("1.2.3") are not paths.
 */
export const looksLikePath = (text: string) => {
  const value = text.trim();
  if (!value || value.length > 240 || /\s/.test(value)) return false;
  if (/^[a-z][\w+.-]*:\/\//i.test(value) || value.includes("*")) return false;
  const segments = value.replace(/^(?:\.{1,2}\/|\/+)/, "").split("/");
  if (segments.some((segment) => !PATH_SEGMENT.test(segment))) return false;
  const name = segments[segments.length - 1];
  if (BARE_FILES.has(name.toLowerCase())) return true;
  // A name with an extension of letters: "page.tsx", ".env.local", not "1.2.3".
  const dot = name.lastIndexOf(".");
  if (dot === -1 || dot === name.length - 1) return false;
  const extension = name.slice(dot + 1);
  if (!/^[a-z][a-z0-9]{0,9}$/i.test(extension)) return false;
  // "e.g" / "i.e" and the like.
  if (segments.length === 1 && name.length <= 3) return false;
  return true;
};

/** "./src/app/page.tsx" → "src/app/page.tsx". */
export const cleanPath = (path: string) =>
  path.trim().replace(/^\.\//, "").replace(/^\/+/, "");

/** The value of `title="…"` / `file=…` style attributes in a fence's meta. */
const ATTRIBUTE =
  /\b(?:title|file|filename|path|name)=(?:"([^"]+)"|'([^']+)'|(\S+))/i;

export interface FenceInfo {
  /** The language named by the fence, or null. */
  language: CodeLanguage | null;
  /** The fence's raw language word (e.g. "typescript"), lower case. */
  languageName: string | null;
  /** A file path the fence names, cleaned. */
  path: string | null;
}

/**
 * Reads a fence's info string: "tsx src/app/page.tsx", "tsx:src/app/page.tsx",
 * "tsx title=\"src/app/page.tsx\"", or just "src/app/page.tsx".
 * `info` is the first word (the "language") and `meta` the rest.
 */
export const parseFence = (
  info: string | null | undefined,
  meta?: string | null,
): FenceInfo => {
  let word = (info ?? "").trim();
  let path: string | null = null;

  // "tsx:src/app/page.tsx" or "src/app/page.tsx" in the language slot.
  const colon = word.indexOf(":");
  if (colon > 0 && looksLikePath(word.slice(colon + 1))) {
    path = word.slice(colon + 1);
    word = word.slice(0, colon);
  } else if (looksLikePath(word) && !resolveLanguage(word)) {
    path = word;
    word = "";
  }

  if (!path && meta) {
    const attribute = ATTRIBUTE.exec(meta);
    const candidate = attribute
      ? (attribute[1] ?? attribute[2] ?? attribute[3])
      : meta.trim().split(/\s+/)[0];
    if (candidate && looksLikePath(candidate)) path = candidate;
  }

  const languageName = word ? word.toLowerCase() : null;
  const language =
    resolveLanguage(languageName) ??
    (path ? resolveLanguage(extensionOf(path)) : null);
  return {
    language: languageName && PLAIN.has(languageName) ? null : language,
    languageName,
    path: path ? cleanPath(path) : null,
  };
};

/** The text up to the first line break (all of it when there is none). */
const firstLine = (text: string) => {
  const end = text.indexOf("\n");
  return end === -1 ? text : text.slice(0, end);
};

const extensionOf = (path: string) => {
  const name = path.split("/").pop() ?? "";
  if (BARE_FILES.has(name.toLowerCase())) return name.toLowerCase();
  const dot = name.lastIndexOf(".");
  return dot > 0 || (dot === 0 && name.length > 1) ? name.slice(dot + 1) : "";
};

/**
 * A path named in the block's first line, as models often write it:
 * "// src/app/page.tsx", "# File: app.py", "<!-- index.html -->".
 */
export const pathFromFirstLine = (code: string) => {
  const first = firstLine(code).trim();
  const match =
    /^(?:\/\/|#|--|;|\/\*|<!--)\s*(?:file(?:name)?:|path:)?\s*([^\s*]+?)\s*(?:\*\/|-->)?$/i.exec(
      first,
    );
  if (!match) return null;
  return looksLikePath(match[1]) && match[1].includes(".")
    ? cleanPath(match[1])
    : null;
};

const FENCE_OPEN = /^( {0,3})(`{3,}|~{3,})([^`]*)$/;

/**
 * A line that names a file and nothing else, as models write it right above
 * a code block: "`src/app/page.tsx`", "**src/app/page.tsx:**",
 * "### src/app/page.tsx", "File: `src/app/page.tsx`".
 */
export const pathFromLabelLine = (line: string) => {
  let text = line.trim();
  text = text.replace(/^#{1,6}\s+/, "");
  text = text.replace(/^[-*]\s+/, "");
  // Unwrap emphasis and code ticks, in any nesting, with a trailing colon.
  for (let i = 0; i < 3; i += 1) {
    text = text
      .replace(/:$/, "")
      .replace(/^(\*\*|__|\*|_)(.+)\1$/, "$2")
      .replace(/^`([^`]+)`$/, "$1")
      .trim();
  }
  text = text.replace(
    /^(?:\*\*)?(?:file(?:name)?|path)\s*:\s*(?:\*\*)?\s*/i,
    "",
  );
  text = text
    .replace(/^`([^`]+)`$/, "$1")
    .replace(/:$/, "")
    .trim();
  return looksLikePath(text) ? cleanPath(text) : null;
};

/**
 * Moves a path written on the line above a fence into the fence itself
 * (```tsx src/app/page.tsx), and drops that line, so the block header shows
 * it. Fences that already name a path are left alone, and nothing inside a
 * code block is touched.
 */
export const hoistFencePaths = (markdown: string) => {
  if (!markdown.includes("```") && !markdown.includes("~~~")) return markdown;
  const lines = markdown.split("\n");
  let fence: string | null = null;
  // Index of the last line outside code that held a lone path.
  let labelIndex = -1;
  let label: string | null = null;
  const drop = new Set<number>();

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (fence) {
      // A closing fence uses the opener's character, at least as long.
      const closing = line.trim();
      if (
        closing.length >= fence.length &&
        [...closing].every((char) => char === fence![0])
      ) {
        fence = null;
      }
      continue;
    }
    const open = FENCE_OPEN.exec(line);
    if (open) {
      fence = open[2];
      const info = open[3].trim();
      const [word = "", ...rest] = info.split(/\s+/);
      const parsed = parseFence(word, rest.join(" "));
      if (!parsed.path && label !== null) {
        const kept = rest.length > 0 ? ` ${rest.join(" ")}` : "";
        lines[i] =
          `${open[1]}${open[2]}${word ? `${word} ${label}` : label}${kept}`;
        drop.add(labelIndex);
        // The blank line between the label and the fence goes too.
        for (let j = labelIndex + 1; j < i; j += 1) drop.add(j);
      }
      label = null;
      continue;
    }
    if (line.trim() === "") {
      // One blank line between label and fence is fine; more breaks the pair.
      if (label !== null && i - labelIndex > 1) label = null;
      continue;
    }
    const path = pathFromLabelLine(line);
    label = path;
    labelIndex = i;
  }
  return drop.size === 0
    ? markdown
    : lines.filter((_, index) => !drop.has(index)).join("\n");
};

/**
 * The block's language: the fence's, else the path's extension, else a
 * guess from the code for the few cases that are unmistakable.
 */
export const detectLanguage = ({
  fence,
  path,
  code,
}: {
  fence?: string | null;
  path?: string | null;
  code: string;
}): CodeLanguage | null => {
  if (fence && PLAIN.has(fence.toLowerCase())) return null;
  const named = resolveLanguage(fence);
  if (named) return named;
  if (path) {
    const byPath = resolveLanguage(extensionOf(path));
    if (byPath) return byPath;
  }
  return guessLanguage(code);
};

const guessLanguage = (code: string): CodeLanguage | null => {
  const text = code.trimStart();
  if (!text) return null;
  const first = firstLine(text);
  if (/^#!.*\b(?:ba|z)?sh\b/.test(first)) return LANGUAGES.sh;
  if (/^#!.*\bpython/.test(first)) return LANGUAGES.python;
  if (/^#!.*\bnode\b/.test(first)) return LANGUAGES.js;
  if (/^diff --git /.test(first) || /^@@ -\d/.test(first))
    return LANGUAGES.diff;
  if (/^--- \S/.test(first) && /\n\+\+\+ \S/.test(text)) return LANGUAGES.diff;
  if (/^\$ \S/.test(first)) return LANGUAGES.sh;
  if (/^<!doctype html|^<html[\s>]/i.test(first)) return LANGUAGES.html;
  if (/^[{[]/.test(text)) {
    try {
      JSON.parse(text);
      return LANGUAGES.json;
    } catch {
      return null;
    }
  }
  return null;
};

/** Blocks longer than this many lines start collapsed… */
export const COLLAPSE_OVER = 25;
/** …showing this many. */
export const COLLAPSED_LINES = 20;

export interface CollapseState {
  /** Long enough to collapse. */
  collapsible: boolean;
  /** Showing only the first `COLLAPSED_LINES` lines now. */
  collapsed: boolean;
  /** Lines shown. */
  visible: number;
  /** Lines hidden behind "Show all". */
  hidden: number;
}

export const collapseState = (
  lineCount: number,
  expanded: boolean,
): CollapseState => {
  const collapsible = lineCount > COLLAPSE_OVER;
  const collapsed = collapsible && !expanded;
  const visible = collapsed ? COLLAPSED_LINES : lineCount;
  return { collapsible, collapsed, visible, hidden: lineCount - visible };
};

/** Lines in a block; a trailing newline does not start a new line. */
export const countLines = (code: string) =>
  code === "" ? 1 : code.replace(/\n$/, "").split("\n").length;

/** How a diff line is tinted. */
export type DiffLineKind = "add" | "del" | "hunk" | "meta" | null;

export const diffLineKind = (line: string): DiffLineKind => {
  if (line.startsWith("+++") || line.startsWith("---")) return "meta";
  if (line.startsWith("diff ") || line.startsWith("index ")) return "meta";
  if (line.startsWith("@@")) return "hunk";
  if (line.startsWith("+")) return "add";
  if (line.startsWith("-")) return "del";
  return null;
};

/**
 * Inline code that names a file: "src/app/page.tsx", "./page.tsx:12".
 * Returns the cleaned path without a line suffix, or null.
 */
export const inlineFilePath = (text: string) => {
  const value = text.trim().replace(/:\d+(?::\d+)?$/, "");
  return looksLikePath(value) ? cleanPath(value) : null;
};
