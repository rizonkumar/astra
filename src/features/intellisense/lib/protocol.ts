/** Messages between the page and the TypeScript worker. Paths are project-relative. */

export interface SourceText {
  path: string;
  /** null removes the file. */
  text: string | null;
}

export interface TsDiagnostic {
  from: number;
  to: number;
  line: number;
  column: number;
  /** `unused` is code to fade, not a problem. */
  severity: "error" | "warning" | "unused";
  message: string;
  code: number;
}

export interface TsCompletion {
  label: string;
  kind: string;
  sortText: string;
  /** Text to insert when it isn't the label. */
  insertText?: string;
  /** The module an auto-import would come from. */
  source?: string;
  /** Opaque TypeScript data that names this entry again. */
  data?: unknown;
  /** Replaces this span instead of the typed word. */
  from?: number;
  to?: number;
}

export interface TsCompletions {
  /** Start of the typed word. */
  from: number;
  entries: TsCompletion[];
  /** More matched than were sent, so typing on must ask again. */
  truncated: boolean;
}

export interface TextEdit {
  from: number;
  to: number;
  text: string;
}

export interface CompletionDetails {
  signature: string;
  documentation: string;
  /** Edits to the same file that go with it (an auto-import). */
  edits: TextEdit[];
}

export interface HoverInfo {
  from: number;
  to: number;
  signature: string;
  documentation: string;
}

export interface CodeLocation {
  path: string;
  /** 1-based. */
  line: number;
  /** 0-based. */
  column: number;
  length: number;
  /** The whole line, for lists. */
  lineText: string;
  /** Inside node_modules or TypeScript's own libraries. */
  external: boolean;
}

export interface TsApi {
  setFiles: (files: SourceText[]) => void;
  /** Adds type files of installed packages; `complete` once every import was looked up. */
  setPackages: (files: SourceText[], complete: boolean) => void;
  /** Packages the project's code and configuration refer to. */
  neededPackages: () => string[];
  diagnostics: (path: string) => TsDiagnostic[];
  completions: (path: string, position: number) => TsCompletions | null;
  completionDetails: (
    path: string,
    position: number,
    entry: TsCompletion,
  ) => CompletionDetails | null;
  hover: (path: string, position: number) => HoverInfo | null;
  definition: (path: string, position: number) => CodeLocation[];
  references: (path: string, position: number) => CodeLocation[];
}

export type TsMethod = keyof TsApi;

export interface TsRequest {
  id: number;
  method: TsMethod;
  args: unknown[];
}

export type TsResponse =
  | { id: number; ok: true; result: unknown }
  | { id: number; ok: false; error: string };
