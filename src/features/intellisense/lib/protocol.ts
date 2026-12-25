/** Messages between the page and the TypeScript worker. Paths are project-relative. */
import type { Indent } from "@/features/editor/store/use-file-style";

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

/** A use of a symbol in the file it was asked about. */
export interface SymbolHighlight {
  from: number;
  to: number;
  /** It gets its value here. */
  write: boolean;
}

export interface SignatureParameter {
  label: string;
  documentation: string;
}

/** One way to call a function: `prefix`, its parameters, then `suffix`. */
export interface Signature {
  prefix: string;
  parameters: SignatureParameter[];
  separator: string;
  suffix: string;
  documentation: string;
  /** Ends in a "...rest" parameter that takes every further argument. */
  variadic: boolean;
}

export interface SignatureHelp {
  signatures: Signature[];
  /** The one that fits what is typed so far. */
  selected: number;
  /** Which argument the cursor is at, counted from 0. */
  argument: number;
  /** Where the call's arguments start. */
  from: number;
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

export type SymbolKind =
  "component" | "function" | "class" | "method" | "type" | "enum" | "variable";

/** Something the project's own code declares. */
export interface CodeSymbol {
  name: string;
  kind: SymbolKind;
  path: string;
  /** 1-based. */
  line: number;
  /** 0-based. */
  column: number;
  length: number;
  /** The class or function it is in; null at the top of its file. */
  container: string | null;
}

/** Edits to one file, as offsets into its text with \n line breaks. */
export interface FileEdits {
  path: string;
  /** Length of the text the offsets fit, to notice when it has changed. */
  length: number;
  /** `old` is the text each edit replaces, for the same reason. */
  edits: (TextEdit & { old: string })[];
}

/** What can be renamed at a position, or why nothing can. */
export type RenameTarget =
  | {
      name: string;
      /** Places the name is used, and the files they are in. */
      places: number;
      files: string[];
    }
  | { error: string };

export interface CodeFix {
  title: string;
  /** Edits to the file the problem is in. */
  edits: TextEdit[];
}

export interface TsApi {
  setFiles: (files: SourceText[]) => void;
  /** Adds type files of installed packages; `complete` once every import was looked up. */
  setPackages: (files: SourceText[], complete: boolean) => void;
  /** Packages the project's code and configuration refer to. */
  neededPackages: () => string[];
  diagnostics: (path: string) => TsDiagnostic[];
  /** The same without the code to fade, for checking many files. */
  errors: (path: string) => TsDiagnostic[];
  completions: (path: string, position: number) => TsCompletions | null;
  completionDetails: (
    path: string,
    position: number,
    entry: TsCompletion,
  ) => CompletionDetails | null;
  hover: (path: string, position: number) => HoverInfo | null;
  /**
   * The call the cursor is in. `typed` is the character that asks for it:
   * within text or a comment it asks for nothing.
   */
  signatures: (
    path: string,
    position: number,
    typed?: "(" | ",",
  ) => SignatureHelp | null;
  /** Every use in the file of the symbol at a position. */
  highlights: (path: string, position: number) => SymbolHighlight[];
  definition: (path: string, position: number) => CodeLocation[];
  references: (path: string, position: number) => CodeLocation[];
  /** What every file of the project declares, file by file. */
  symbols: () => CodeSymbol[];
  /** The text of a package's (or TypeScript's own) file a location names. */
  librarySource: (path: string) => string | null;
  renameTarget: (path: string, position: number) => RenameTarget;
  /** Every edit that gives the symbol its new name; empty if it can't be. */
  rename: (path: string, position: number, name: string) => FileEdits[];
  /** Fixes for one reported problem. */
  fixes: (
    path: string,
    from: number,
    to: number,
    code: number,
    indent?: Indent,
  ) => CodeFix[];
  /** Imports for every name in the file that another module exports. */
  addMissingImports: (path: string, indent?: Indent) => TextEdit[];
  /** Sorts imports and drops the ones nothing uses. */
  organizeImports: (path: string, indent?: Indent) => TextEdit[];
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
