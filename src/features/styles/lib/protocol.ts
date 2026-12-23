import type { StyleService } from "./style-service";

/** A file as the service sees it: its text has `\n` line breaks. */
export interface StyleText {
  path: string;
  text: string;
}

export interface StyleRange {
  from: number;
  to: number;
}

export interface StyleProblem extends StyleRange {
  severity: "error" | "warning";
  message: string;
  source: "css" | "tailwind";
  /** Both count from 1. */
  line: number;
  column: number;
}

/** 0 to 1 each. */
export interface Rgba {
  red: number;
  green: number;
  blue: number;
  alpha: number;
}

export interface StyleColor extends StyleRange {
  /** What to paint the swatch with. */
  css: string;
  /** Set when the text is the colour itself, so a new one can replace it. */
  value?: Rgba;
}

export interface StyleCompletion {
  label: string;
  type: "class" | "keyword" | "property" | "constant" | "function" | "variable";
  detail?: string;
  info?: string;
  /** A colour the option stands for. */
  color?: string;
  insert: string;
  /** `insert` has `${…}` fields to tab through. */
  snippet?: boolean;
  /** Ends in ":", so more suggestions follow it. */
  variant?: boolean;
}

export interface StyleCompletions extends StyleRange {
  options: StyleCompletion[];
  /** The editor may narrow the list itself while the word goes on. */
  complete: boolean;
}

export interface StyleHover extends StyleRange {
  /** CSS to show in the editor's colours. */
  code?: string;
  text?: string;
}

/** What one Tailwind class does, for changing an element's classes. */
export interface ClassDescription {
  name: string;
  /** "md", "hover"; without the project's own prefix. */
  variants: string[];
  important: boolean;
  /** The CSS properties it sets; none when Tailwind doesn't know it. */
  sets: string[];
}

/** A named value of the project's theme. */
export interface ThemeValue {
  name: string;
  css: string;
  /** For the page itself, which may have a dark theme of its own. */
  live: string;
  /** The project defines it, rather than Tailwind's defaults. */
  own: boolean;
}

export interface ThemeValues {
  colors: ThemeValue[];
  fontSizes: ThemeValue[];
}

export type StyleApi = Pick<
  StyleService,
  | "setProject"
  | "problems"
  | "colors"
  | "completions"
  | "hover"
  | "recolor"
  | "describe"
  | "themeValues"
  | "classFor"
>;
export type StyleMethod = keyof StyleApi;

export interface StyleRequest {
  id: number;
  method: StyleMethod;
  args: unknown[];
}

export type StyleResponse =
  | { id: number; ok: true; result: unknown }
  | { id: number; ok: false; error: string };
