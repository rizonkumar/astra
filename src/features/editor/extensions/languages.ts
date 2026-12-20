import { css } from "@codemirror/lang-css";
import { html } from "@codemirror/lang-html";
import { javascript } from "@codemirror/lang-javascript";
import { json } from "@codemirror/lang-json";
import { markdown } from "@codemirror/lang-markdown";
import { python } from "@codemirror/lang-python";
import { yaml } from "@codemirror/lang-yaml";
import { StreamLanguage, type StreamParser } from "@codemirror/language";
import { c, cpp, java, kotlin } from "@codemirror/legacy-modes/mode/clike";
import { dockerFile } from "@codemirror/legacy-modes/mode/dockerfile";
import { go } from "@codemirror/legacy-modes/mode/go";
import { rust } from "@codemirror/legacy-modes/mode/rust";
import { shell } from "@codemirror/legacy-modes/mode/shell";
import { standardSQL } from "@codemirror/legacy-modes/mode/sql";
import { toml } from "@codemirror/legacy-modes/mode/toml";
import type { Extension } from "@codemirror/state";

export interface LanguageInfo {
  label: string;
  extension: () => Extension;
}

const legacy =
  <T>(parser: StreamParser<T>) =>
  () =>
    StreamLanguage.define(parser);

const PLAIN_TEXT: LanguageInfo = { label: "Plain Text", extension: () => [] };

const BY_EXTENSION: Record<string, LanguageInfo> = {
  js: { label: "JavaScript", extension: () => javascript() },
  mjs: { label: "JavaScript", extension: () => javascript() },
  cjs: { label: "JavaScript", extension: () => javascript() },
  jsx: { label: "JavaScript JSX", extension: () => javascript({ jsx: true }) },
  ts: {
    label: "TypeScript",
    extension: () => javascript({ typescript: true }),
  },
  mts: {
    label: "TypeScript",
    extension: () => javascript({ typescript: true }),
  },
  tsx: {
    label: "TypeScript JSX",
    extension: () => javascript({ typescript: true, jsx: true }),
  },
  html: { label: "HTML", extension: () => html() },
  htm: { label: "HTML", extension: () => html() },
  svg: { label: "SVG", extension: () => html() },
  css: { label: "CSS", extension: () => css() },
  json: { label: "JSON", extension: () => json() },
  jsonc: { label: "JSON", extension: () => json() },
  md: { label: "Markdown", extension: () => markdown() },
  mdx: { label: "MDX", extension: () => markdown() },
  py: { label: "Python", extension: () => python() },
  yml: { label: "YAML", extension: () => yaml() },
  yaml: { label: "YAML", extension: () => yaml() },
  toml: { label: "TOML", extension: legacy(toml) },
  sh: { label: "Shell", extension: legacy(shell) },
  bash: { label: "Shell", extension: legacy(shell) },
  zsh: { label: "Shell", extension: legacy(shell) },
  sql: { label: "SQL", extension: legacy(standardSQL) },
  rs: { label: "Rust", extension: legacy(rust) },
  go: { label: "Go", extension: legacy(go) },
  java: { label: "Java", extension: legacy(java) },
  kt: { label: "Kotlin", extension: legacy(kotlin) },
  c: { label: "C", extension: legacy(c) },
  h: { label: "C", extension: legacy(c) },
  cpp: { label: "C++", extension: legacy(cpp) },
  hpp: { label: "C++", extension: legacy(cpp) },
};

const BY_FILENAME: Record<string, LanguageInfo> = {
  dockerfile: { label: "Dockerfile", extension: legacy(dockerFile) },
  ".env": { label: "Shell", extension: legacy(shell) },
  ".bashrc": { label: "Shell", extension: legacy(shell) },
  ".zshrc": { label: "Shell", extension: legacy(shell) },
};

export const getLanguage = (fileName: string): LanguageInfo => {
  const lower = fileName.toLowerCase();
  const byName = BY_FILENAME[lower];
  if (byName) return byName;
  const dot = lower.lastIndexOf(".");
  if (dot <= 0) return PLAIN_TEXT;
  return BY_EXTENSION[lower.slice(dot + 1)] ?? PLAIN_TEXT;
};
