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

export type StyleApi = Pick<
  StyleService,
  "setProject" | "problems" | "colors" | "completions" | "hover" | "recolor"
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
