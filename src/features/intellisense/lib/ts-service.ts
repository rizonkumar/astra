import type * as TS from "typescript";

import type { Indent } from "@/features/editor/store/use-file-style";

import { isCodeFile, isConfigFile } from "./code-files";
import { packageOf } from "./packages";
import type {
  CodeFix,
  CodeLocation,
  CodeSymbol,
  CompletionDetails,
  FileEdits,
  HoverInfo,
  RenameTarget,
  SignatureHelp,
  SourceText,
  SymbolHighlight,
  TextEdit,
  TsApi,
  TsCompletion,
  TsCompletions,
  TsDiagnostic,
} from "./protocol";
import { symbolsOf } from "./symbols";

const ROOT = "/project";
const LIB_ROOT = "/typescript-lib";
const DEFAULT_INDENT: Indent = { useTabs: false, size: 2, tabWidth: 2 };
const MAX_COMPLETIONS = 300;
const MAX_REFERENCES = 1_000;
/** `from "@scope/…`, `import("@scope/…` or `require("@scope/…` before the cursor. */
const SCOPED_IMPORT =
  /(?:\bfrom|\bimport|\brequire)\s*\(?\s*["'](@[\w.-]+\/[\w.-]*)$/;
/** TypeScript has hundreds of ways to call some of its own functions. */
const MAX_SIGNATURES = 50;
/** Names in imports and `{ shorthand }` keep meaning what they meant. */
const RENAME_PREFERENCES: TS.UserPreferences = {
  providePrefixAndSuffixTextForRename: true,
  allowRenameOfImportPath: false,
};

/**
 * Errors that hold whether or not packages' types are loaded. Until they are,
 * anything else could be a false alarm about a type we haven't seen yet.
 */
const SAFE_CODES = new Set([
  2300, // Duplicate identifier
  2451, // Cannot redeclare block-scoped variable
  2454, // Variable is used before being assigned
  2554, // Wrong number of arguments: what a missing package gives takes any
  2588, // Cannot assign to a constant
]);
/** One type isn't assignable to another, as a value or as an argument. */
const MISMATCH_CODES = new Set([2322, 2345]);
/** "Cannot find name", which can also be a global some @types package adds. */
const UNKNOWN_NAME_CODES = new Set([2304, 2552]);
const PACKAGE_GLOBALS = new Set(
  "process Buffer global require module exports __dirname __filename describe it test expect suite beforeEach afterEach beforeAll afterAll vi jest cy React JSX NodeJS Bun Deno $ jQuery google".split(
    " ",
  ),
);

const PLAIN_TYPE =
  /^(?:(string|number|boolean|bigint|symbol)|(true|false)|("(?:[^"\\]|\\.)*")|(-?\d[\d.e+-]*)(n?))$/;

/**
 * The kinds of a plain type ("string") and its literals ("a", "b"), or null
 * for any type that isn't made of just those.
 */
const plainTypes = (type: string) => {
  const parts = type.split(/ \| (?=(?:[^"]*"[^"]*")*[^"]*$)/).map((part) => {
    const match = PLAIN_TYPE.exec(part);
    if (!match) return null;
    const [, whole, bool, text, number, big] = match;
    if (whole) return { kind: whole, literal: null };
    if (bool) return { kind: "boolean", literal: null };
    if (text) return { kind: "string", literal: part };
    return number && { kind: big ? "bigint" : "number", literal: part };
  });
  return parts.every((part) => !!part) ? parts : null;
};

/**
 * Whether a mismatch holds without package types: both sides are plain and
 * nothing fits. A type that is missing counts as `any`, which fits anywhere;
 * where some of it fits, a package's type guard may have ruled out the rest.
 */
const isPlainMismatch = (message: string) => {
  const [, from, to] =
    /^(?:Type|Argument of type) '(.+)' is not assignable to (?:type|parameter of type) '(.+)'\.$/.exec(
      message,
    ) ?? [];
  const given = from && plainTypes(from);
  const wanted = to && plainTypes(to);
  if (!given || !wanted) return false;
  return !given.some((a) =>
    wanted.some(
      (b) =>
        a.kind === b.kind &&
        (!a.literal || !b.literal || a.literal === b.literal),
    ),
  );
};

type Ts = typeof TS;

interface Entry {
  text: string;
  version: number;
  snapshot?: TS.IScriptSnapshot;
}

const absolute = (path: string) => `${ROOT}/${path}`;
const relative = (path: string) => path.slice(ROOT.length + 1);
/** "react/index.d.ts": how a file outside the project is named. */
const libraryPath = (fileName: string) =>
  fileName.replace(/^.*\/node_modules\//, "");
const toLf = (text: string) => text.replace(/\r\n?/g, "\n");

/**
 * TypeScript's language service over an in-memory project: the project's own
 * files, the type files of its installed packages and TypeScript's libraries.
 * It has no browser or worker code, so tests can drive it directly.
 */
export class TsService implements TsApi {
  private readonly files = new Map<string, Entry>();
  /** Every folder that holds a file, for module resolution. */
  private folders = new Set<string>();
  private readonly registry: TS.DocumentRegistry;
  private service: TS.LanguageService | null = null;
  private config: { options: TS.CompilerOptions; types: string[] } | null =
    null;
  private roots: string[] | null = null;
  private projectVersion = 0;
  private packagesComplete = false;
  private readonly imports = new Map<
    string,
    { version: number; names: string[] }
  >();
  private readonly symbolsByFile = new WeakMap<TS.SourceFile, CodeSymbol[]>();

  constructor(
    private readonly ts: Ts,
    libs: Record<string, string>,
  ) {
    this.registry = ts.createDocumentRegistry(true, ROOT);
    for (const [name, text] of Object.entries(libs)) {
      this.write(`${LIB_ROOT}/${name}`, text);
    }
  }

  setFiles = (files: SourceText[]) => {
    let structure = false;
    for (const { path, text } of files) {
      const name = absolute(path);
      const existed = this.files.has(name);
      if (text === null) {
        // Its version starts over if it comes back.
        this.files.delete(name);
        this.imports.delete(name);
        structure ||= existed;
      } else {
        const next = toLf(text);
        if (existed && this.files.get(name)?.text === next) continue;
        this.write(name, next);
        structure ||= !existed;
      }
      if (isConfigFile(path)) structure = true;
      this.projectVersion++;
    }
    if (structure) this.restart();
  };

  setPackages = (files: SourceText[], complete: boolean) => {
    for (const { path, text } of files) {
      if (text === null) this.files.delete(absolute(path));
      else this.write(absolute(path), text);
    }
    this.packagesComplete = complete;
    // Failed lookups are remembered by the running service, so begin afresh.
    if (files.length > 0) this.restart();
    this.projectVersion++;
  };

  neededPackages = () => {
    const { options, types } = this.compilerConfig();
    const names = new Set(types);
    const aliases = Object.keys(options.paths ?? {}).map((alias) =>
      alias.replace(/\*.*$/, ""),
    );
    const isAlias = (specifier: string) =>
      aliases.some((prefix) => prefix && specifier.startsWith(prefix));

    let usesJsx = false;
    for (const root of this.rootNames()) {
      usesJsx ||= /x$/i.test(root);
      for (const specifier of this.importsOf(root)) {
        if (isAlias(specifier)) continue;
        const name = packageOf(specifier);
        if (name) names.add(name);
      }
    }
    if (usesJsx) {
      names.add(packageOf(options.jsxImportSource ?? "react") ?? "react");
    }
    for (const name of this.typesInPackageJson()) names.add(name);
    return [...names];
  };

  errors = (path: string): TsDiagnostic[] => {
    const name = absolute(path);
    if (!this.files.has(name)) return [];
    const service = this.languageService();
    return this.described([
      ...service.getSyntacticDiagnostics(name),
      ...service
        .getSemanticDiagnostics(name)
        .filter((diagnostic) => this.isTrustworthy(diagnostic)),
    ]);
  };

  diagnostics = (path: string): TsDiagnostic[] => {
    const name = absolute(path);
    if (!this.files.has(name)) return [];
    const unused = this.languageService()
      .getSuggestionDiagnostics(name)
      .filter((diagnostic) => diagnostic.reportsUnnecessary);
    return [...this.errors(path), ...this.described(unused)];
  };

  private described(diagnostics: readonly TS.Diagnostic[]): TsDiagnostic[] {
    const { Warning, Error: ErrorCategory } = this.ts.DiagnosticCategory;
    return diagnostics.flatMap((diagnostic) => {
      const { file, start, length, category } = diagnostic;
      if (!file || start === undefined) return [];
      const position = file.getLineAndCharacterOfPosition(start);
      let severity: TsDiagnostic["severity"] = "unused";
      if (category === ErrorCategory) severity = "error";
      else if (category === Warning) severity = "warning";
      return [
        {
          from: start,
          to: start + (length ?? 0),
          line: position.line + 1,
          column: position.character + 1,
          severity,
          message: this.ts.flattenDiagnosticMessageText(
            diagnostic.messageText,
            "\n",
          ),
          code: diagnostic.code,
        },
      ];
    });
  }

  completions = (path: string, position: number): TsCompletions | null => {
    const name = absolute(path);
    const text = this.files.get(name)?.text;
    if (text === undefined) return null;
    const nameFrom = nameStart(text, position);
    const afterDot = /\??\.\s*$/.test(text.slice(0, nameFrom));
    const info = this.languageService().getCompletionsAtPosition(
      name,
      position,
      {
        // Every export of every package is only worth it for a typed word.
        includeCompletionsForModuleExports:
          position - nameFrom > 1 && !afterDot,
        includeCompletionsWithInsertText: true,
        includePackageJsonAutoImports: "off",
      },
    );
    if (!info) return null;

    const scoped = this.scopedPackages(text, position);
    // What is typed can have a hyphen in a string, an attribute's name or an
    // import's path. An entry with its own text may replace the dot as well.
    const from = Math.min(
      nameFrom,
      scoped?.from ?? nameFrom,
      info.optionalReplacementSpan?.start ?? nameFrom,
      ...info.entries
        .filter(({ insertText }) => insertText === undefined)
        .map(({ replacementSpan }) => replacementSpan?.start ?? nameFrom),
    );
    const typed = text.slice(from, position).toLowerCase();
    const matches = [...info.entries, ...(scoped?.entries ?? [])].filter(
      ({ name: label }) => {
        if (!typed) return true;
        const lower = label.toLowerCase();
        return lower.startsWith(typed) || isSubsequence(typed, lower);
      },
    );
    matches.sort(
      (a, b) =>
        Number(b.name.toLowerCase().startsWith(typed)) -
          Number(a.name.toLowerCase().startsWith(typed)) ||
        a.sortText.localeCompare(b.sortText) ||
        a.name.localeCompare(b.name),
    );
    return {
      from,
      // The second letter also brings in auto-imports.
      truncated:
        matches.length > MAX_COMPLETIONS || (!afterDot && typed.length < 2),
      entries: matches.slice(0, MAX_COMPLETIONS).map((entry) => ({
        label: entry.name,
        kind: entry.kind,
        sortText: entry.sortText,
        insertText: entry.insertText,
        source: entry.source,
        data: entry.data,
        ...(entry.replacementSpan && {
          from: entry.replacementSpan.start,
          to: entry.replacementSpan.start + entry.replacementSpan.length,
        }),
      })),
    };
  };

  completionDetails = (
    path: string,
    position: number,
    entry: TsCompletion,
  ): CompletionDetails | null => {
    const name = absolute(path);
    const details = this.languageService().getCompletionEntryDetails(
      name,
      position,
      entry.label,
      { semicolons: this.ts.SemicolonPreference.Insert },
      entry.source,
      {},
      entry.data as TS.CompletionEntryData | undefined,
    );
    if (!details) return null;
    return {
      signature: this.ts.displayPartsToString(details.displayParts),
      documentation: this.documentation(details.documentation, details.tags),
      edits: (details.codeActions ?? [])
        .flatMap(({ changes }) => changes)
        .filter(({ fileName }) => fileName === name)
        .flatMap(({ textChanges }) =>
          textChanges.map(({ span, newText }) => ({
            from: span.start,
            to: span.start + span.length,
            text: toLf(newText),
          })),
        ),
    };
  };

  hover = (path: string, position: number): HoverInfo | null => {
    const info = this.languageService().getQuickInfoAtPosition(
      absolute(path),
      position,
    );
    if (!info) return null;
    return {
      from: info.textSpan.start,
      to: info.textSpan.start + info.textSpan.length,
      signature: this.ts.displayPartsToString(info.displayParts),
      documentation: this.documentation(info.documentation, info.tags),
    };
  };

  signatures = (
    path: string,
    position: number,
    typed?: "(" | ",",
  ): SignatureHelp | null => {
    const help = this.languageService().getSignatureHelpItems(
      absolute(path),
      position,
      {
        triggerReason: typed
          ? { kind: "characterTyped", triggerCharacter: typed }
          : { kind: "invoked" },
      },
    );
    if (!help) return null;
    const { items, selectedItemIndex, argumentIndex, applicableSpan } = help;
    const text = (parts: TS.SymbolDisplayPart[]) =>
      this.ts.displayPartsToString(parts);
    // Keep the one that fits when there are too many to send.
    const first = Math.max(0, selectedItemIndex - MAX_SIGNATURES + 1);
    return {
      signatures: items.slice(first, first + MAX_SIGNATURES).map((item) => ({
        prefix: text(item.prefixDisplayParts),
        separator: text(item.separatorDisplayParts),
        suffix: text(item.suffixDisplayParts),
        documentation: this.documentation(item.documentation, item.tags),
        variadic: item.isVariadic,
        parameters: item.parameters.map((parameter) => ({
          label: text(parameter.displayParts),
          documentation: text(parameter.documentation),
        })),
      })),
      selected: selectedItemIndex - first,
      argument: argumentIndex,
      from: applicableSpan.start,
    };
  };

  highlights = (path: string, position: number): SymbolHighlight[] => {
    const name = absolute(path);
    const text = this.files.get(name)?.text;
    if (text === undefined) return [];
    const { none, writtenReference } = this.ts.HighlightSpanKind;
    return (
      this.languageService().getDocumentHighlights(name, position, [name]) ?? []
    )
      .flatMap(({ highlightSpans }) => highlightSpans)
      .filter(
        ({ kind, textSpan }) =>
          // Without a kind it is a keyword and its partners ("if", "else"),
          // or the two tags of an element.
          kind !== none || /[</]/.test(text[textSpan.start - 1] ?? ""),
      )
      .slice(0, MAX_REFERENCES)
      .map(({ kind, textSpan }) => ({
        from: textSpan.start,
        to: textSpan.start + textSpan.length,
        write: kind === writtenReference,
      }));
  };

  definition = (path: string, position: number) =>
    this.locations(
      this.languageService().getDefinitionAtPosition(absolute(path), position),
    );

  references = (path: string, position: number) =>
    this.locations(
      this.languageService()
        .getReferencesAtPosition(absolute(path), position)
        ?.slice(0, MAX_REFERENCES),
    );

  symbols = () => {
    const program = this.languageService().getProgram();
    return this.rootNames().flatMap((name) => {
      const file = program?.getSourceFile(name);
      if (!file) return [];
      // A file that didn't change keeps its parsed source.
      const known = this.symbolsByFile.get(file);
      if (known) return known;
      const symbols = symbolsOf(this.ts, file, relative(name));
      this.symbolsByFile.set(file, symbols);
      return symbols;
    });
  };

  librarySource = (path: string) =>
    this.languageService()
      .getProgram()
      ?.getSourceFiles()
      .find(
        ({ fileName }) =>
          !this.isOwn(fileName) && libraryPath(fileName) === path,
      )?.text ?? null;

  renameTarget = (path: string, position: number): RenameTarget => {
    const name = absolute(path);
    const info = this.languageService().getRenameInfo(
      name,
      position,
      RENAME_PREFERENCES,
    );
    if (!info.canRename) return { error: info.localizedErrorMessage };
    const spans = this.renameSpans(name, position);
    if (!spans) return { error: "This name comes from a package." };
    return {
      name: this.files
        .get(name)!
        .text.slice(
          info.triggerSpan.start,
          info.triggerSpan.start + info.triggerSpan.length,
        ),
      places: spans.length,
      files: [...new Set(spans.map(({ fileName }) => relative(fileName)))],
    };
  };

  rename = (path: string, position: number, name: string): FileEdits[] => {
    const byFile = new Map<string, FileEdits>();
    for (const span of this.renameSpans(absolute(path), position) ?? []) {
      const { fileName, textSpan, prefixText = "", suffixText = "" } = span;
      const { text } = this.files.get(fileName)!;
      const file = byFile.get(fileName) ?? {
        path: relative(fileName),
        length: text.length,
        edits: [],
      };
      const from = textSpan.start;
      const to = from + textSpan.length;
      file.edits.push({
        from,
        to,
        text: `${prefixText}${name}${suffixText}`,
        old: text.slice(from, to),
      });
      byFile.set(fileName, file);
    }
    for (const { edits } of byFile.values()) {
      edits.sort((a, b) => a.from - b.from);
    }
    return [...byFile.values()];
  };

  fixes = (
    path: string,
    from: number,
    to: number,
    code: number,
    indent?: Indent,
  ): CodeFix[] => {
    const name = absolute(path);
    return this.languageService()
      .getCodeFixesAtPosition(
        name,
        from,
        to,
        [code],
        this.formatting(indent),
        {},
      )
      .filter(({ changes }) =>
        changes.every(({ fileName }) => fileName === name),
      )
      .map(({ description, changes }) => ({
        title: description,
        edits: this.editsIn(name, changes),
      }));
  };

  addMissingImports = (path: string, indent?: Indent) => {
    const name = absolute(path);
    return this.editsIn(
      name,
      this.languageService().getCombinedCodeFix(
        { type: "file", fileName: name },
        "fixMissingImport",
        this.formatting(indent),
        {},
      ).changes,
    );
  };

  organizeImports = (path: string, indent?: Indent) => {
    const name = absolute(path);
    return this.editsIn(
      name,
      this.languageService().organizeImports(
        { type: "file", fileName: name },
        this.formatting(indent),
        {},
      ),
    );
  };

  /**
   * Where to rename from. An imported name is renamed at its export, so it
   * changes everywhere rather than getting an alias in this file. One that
   * already has an alias (`a as b`) stays a matter of this file.
   */
  private renameOrigin(name: string, position: number) {
    const service = this.languageService();
    const here = { name, position };
    const definitions = service.getDefinitionAtPosition(name, position) ?? [];
    if (definitions.length !== 1) return here;
    const [{ fileName, textSpan }] = definitions;
    if (fileName === name || !this.isOwn(fileName)) return here;
    const nameAt = (file: string, span: TS.TextSpan) =>
      this.files.get(file)?.text.slice(span.start, span.start + span.length);
    const info = service.getRenameInfo(name, position, RENAME_PREFERENCES);
    return info.canRename &&
      nameAt(name, info.triggerSpan) === nameAt(fileName, textSpan)
      ? { name: fileName, position: textSpan.start }
      : here;
  }

  private isOwn(name: string) {
    return name.startsWith(`${ROOT}/`) && !name.includes("/node_modules/");
  }

  /** Where a name is used; null when some of it isn't the project's to change. */
  private renameSpans(name: string, position: number) {
    const service = this.languageService();
    if (!service.getRenameInfo(name, position, RENAME_PREFERENCES).canRename) {
      return null;
    }
    const origin = this.renameOrigin(name, position);
    const spans =
      service.findRenameLocations(
        origin.name,
        origin.position,
        false,
        false,
        RENAME_PREFERENCES,
      ) ?? [];
    const own = spans.every(({ fileName }) => this.isOwn(fileName));
    return own && spans.length > 0 ? spans : null;
  }

  private formatting({
    useTabs,
    size,
    tabWidth,
  }: Indent = DEFAULT_INDENT): TS.FormatCodeSettings {
    return {
      ...this.ts.getDefaultFormatCodeSettings("\n"),
      indentSize: size,
      tabSize: tabWidth,
      convertTabsToSpaces: !useTabs,
    };
  }

  private editsIn(
    name: string,
    changes: readonly TS.FileTextChanges[],
  ): TextEdit[] {
    const text = this.files.get(name)?.text ?? "";
    return changes
      .filter(({ fileName }) => fileName === name)
      .flatMap(({ textChanges }) =>
        textChanges.map(({ span, newText }) => ({
          from: span.start,
          to: span.start + span.length,
          text: toLf(newText),
        })),
      )
      .filter((edit) => text.slice(edit.from, edit.to) !== edit.text)
      .sort((a, b) => a.from - b.from);
  }

  private write(name: string, text: string) {
    const version = (this.files.get(name)?.version ?? 0) + 1;
    this.files.set(name, { text, version });
    for (
      let folder = name.slice(0, name.lastIndexOf("/"));
      folder && !this.folders.has(folder);
      folder = folder.slice(0, folder.lastIndexOf("/"))
    ) {
      this.folders.add(folder);
    }
  }

  /** Parsed files are kept in the registry, so a new service is cheap. */
  private restart() {
    this.service?.dispose();
    this.service = null;
    this.config = null;
    this.roots = null;
    this.folders = new Set();
    for (const name of this.files.keys()) {
      for (
        let folder = name.slice(0, name.lastIndexOf("/"));
        folder && !this.folders.has(folder);
        folder = folder.slice(0, folder.lastIndexOf("/"))
      ) {
        this.folders.add(folder);
      }
    }
  }

  private rootNames() {
    this.roots ??= [...this.files.keys()].filter(
      (name) =>
        name.startsWith(`${ROOT}/`) &&
        !name.includes("/node_modules/") &&
        isCodeFile(name),
    );
    return this.roots;
  }

  private importsOf(name: string) {
    const entry = this.files.get(name);
    if (!entry) return [];
    const cached = this.imports.get(name);
    if (cached?.version === entry.version) return cached.names;
    const { importedFiles, typeReferenceDirectives } = this.ts.preProcessFile(
      entry.text,
      true,
      true,
    );
    const names = [...importedFiles, ...typeReferenceDirectives].map(
      ({ fileName }) => fileName,
    );
    this.imports.set(name, { version: entry.version, names });
    return names;
  }

  private typesInPackageJson() {
    return this.dependencies().filter((name) => name.startsWith("@types/"));
  }

  private dependencies() {
    try {
      const { dependencies, devDependencies } = JSON.parse(
        this.files.get(absolute("package.json"))?.text ?? "{}",
      ) as Record<string, Record<string, string> | undefined>;
      return Object.keys({ ...dependencies, ...devDependencies });
    } catch {
      return [];
    }
  }

  /**
   * The packages of the scope an import names. TypeScript lists every package
   * up to `@scope`, but after its slash only what is installed.
   */
  private scopedPackages(text: string, position: number) {
    const line = text.slice(text.lastIndexOf("\n", position - 1) + 1, position);
    const typed = SCOPED_IMPORT.exec(line)?.[1];
    if (!typed) return null;
    const scope = typed.slice(0, typed.indexOf("/") + 1);
    const names = this.dependencies().filter(
      (name) => name.startsWith(scope) && scope !== "@types/",
    );
    // An alias can look like a scope.
    if (names.length === 0) return null;
    return {
      from: position - typed.length,
      entries: names.map((name): TS.CompletionEntry => ({
        name,
        kind: this.ts.ScriptElementKind.externalModuleName,
        sortText: "11",
      })),
    };
  }

  private readonly fileExists = (name: string) => this.files.has(name);
  private readonly readFile = (name: string) => this.files.get(name)?.text;
  private readonly directoryExists = (name: string) =>
    this.folders.has(name.replace(/\/$/, ""));
  private readonly getDirectories = (name: string) => {
    const prefix = `${name.replace(/\/$/, "")}/`;
    return [...this.folders].flatMap((folder) =>
      folder.startsWith(prefix) && !folder.includes("/", prefix.length)
        ? [folder.slice(prefix.length)]
        : [],
    );
  };

  /** Only asked for what can complete an import's path. */
  private readonly readDirectory = (
    root: string,
    extensions?: readonly string[],
    _exclude?: readonly string[],
    include?: readonly string[],
  ) => {
    const prefix = `${root.replace(/\/$/, "")}/`;
    // "./*" is the folder itself, "**/*" what is under it too.
    const isDeep = include?.some((glob) => glob.startsWith("**")) ?? true;
    return [...this.files.keys()].filter(
      (name) =>
        name.startsWith(prefix) &&
        (isDeep || !name.includes("/", prefix.length)) &&
        (!extensions || extensions.some((ending) => name.endsWith(ending))),
    );
  };

  /** The project's tsconfig (or jsconfig) over defaults that suit a bundler. */
  private compilerConfig() {
    if (this.config) return this.config;
    const { ts } = this;
    const parsed = this.parseConfig();
    const options: TS.CompilerOptions = {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      jsx: ts.JsxEmit.ReactJSX,
      esModuleInterop: true,
      resolveJsonModule: true,
      ...parsed,
      allowJs: true,
      noEmit: true,
      skipLibCheck: true,
      // Build-only settings that would add errors about output.
      composite: false,
      incremental: false,
      declaration: false,
      declarationMap: false,
      emitDeclarationOnly: false,
      isolatedDeclarations: false,
      tsBuildInfoFile: undefined,
      rootDir: undefined,
      outDir: undefined,
    };
    this.config = {
      options,
      types: (options.types ?? []).flatMap((name) => {
        const base = packageOf(name);
        if (!base) return [];
        return name === "node" ? ["@types/node"] : [base];
      }),
    };
    return this.config;
  }

  private parseConfig(): TS.CompilerOptions {
    const read = (name: string) => {
      const host: TS.ParseConfigHost = {
        useCaseSensitiveFileNames: true,
        fileExists: this.fileExists,
        readFile: this.readFile,
        readDirectory: () => [],
      };
      const text = this.readFile(name);
      if (text === undefined) return null;
      const { config } = this.ts.parseConfigFileTextToJson(name, text);
      if (!config) return null;
      return {
        raw: config as {
          files?: string[];
          references?: { path: string }[];
        },
        options: this.ts.parseJsonConfigFileContent(
          config,
          host,
          name.slice(0, name.lastIndexOf("/")),
          undefined,
          name,
        ).options,
      };
    };

    const main =
      read(absolute("tsconfig.json")) ?? read(absolute("jsconfig.json"));
    if (!main) return {};
    // Vite keeps the app's settings in a project that the root one refers to.
    if (main.raw.files?.length === 0) {
      for (const { path } of main.raw.references ?? []) {
        if (/node/i.test(path)) continue;
        const name = absolute(path.replace(/^\.\//, ""));
        const referenced = read(
          name.endsWith(".json") ? name : `${name}/tsconfig.json`,
        );
        if (referenced) return referenced.options;
      }
    }
    return main.options;
  }

  private languageService() {
    if (this.service) return this.service;
    const { ts } = this;
    const { options } = this.compilerConfig();
    const host: TS.LanguageServiceHost = {
      getCompilationSettings: () => options,
      getProjectVersion: () => String(this.projectVersion),
      getScriptFileNames: () => this.rootNames(),
      getScriptVersion: (name) => String(this.files.get(name)?.version ?? 0),
      getScriptSnapshot: (name) => {
        const entry = this.files.get(name);
        if (!entry) return undefined;
        entry.snapshot ??= ts.ScriptSnapshot.fromString(entry.text);
        return entry.snapshot;
      },
      getCurrentDirectory: () => ROOT,
      getDefaultLibFileName: (settings) =>
        `${LIB_ROOT}/${ts.getDefaultLibFileName(settings)}`,
      useCaseSensitiveFileNames: () => true,
      fileExists: this.fileExists,
      readFile: this.readFile,
      directoryExists: this.directoryExists,
      getDirectories: this.getDirectories,
      readDirectory: this.readDirectory,
    };
    this.service = ts.createLanguageService(host, this.registry);
    return this.service;
  }

  private isTrustworthy({ code, messageText }: TS.Diagnostic) {
    if (this.packagesComplete || SAFE_CODES.has(code)) return true;
    const text = this.ts.flattenDiagnosticMessageText(messageText, "\n");
    const quoted = /'([^']+)'/.exec(text)?.[1] ?? "";
    if (MISMATCH_CODES.has(code)) return isPlainMismatch(text);
    if (UNKNOWN_NAME_CODES.has(code)) return !PACKAGE_GLOBALS.has(quoted);
    // A missing file of the project's own, not an asset a bundler handles.
    return code === 2307 && /^\.{1,2}\/(?:.*\/)?[^/.]+$/.test(quoted);
  }

  private documentation(
    parts: TS.SymbolDisplayPart[] | undefined,
    tags: TS.JSDocTagInfo[] | undefined,
  ) {
    const text = this.ts.displayPartsToString(parts);
    const notes = (tags ?? [])
      .filter(({ name }) => name === "deprecated" || name === "returns")
      .map(({ name, text: body }) =>
        `@${name} ${this.ts.displayPartsToString(body)}`.trim(),
      );
    return [text, ...notes].filter(Boolean).join("\n\n");
  }

  private locations(
    spans: readonly TS.DocumentSpan[] | undefined,
  ): CodeLocation[] {
    const program = this.languageService().getProgram();
    return (spans ?? []).flatMap(({ fileName, textSpan }) => {
      const file = program?.getSourceFile(fileName);
      if (!file) return [];
      const { line, character } = file.getLineAndCharacterOfPosition(
        textSpan.start,
      );
      const start = file.getPositionOfLineAndCharacter(line, 0);
      const end = file.text.indexOf("\n", start);
      const external = !this.isOwn(fileName);
      return [
        {
          path: external ? libraryPath(fileName) : relative(fileName),
          line: line + 1,
          column: character,
          length: textSpan.length,
          lineText: file.text
            .slice(start, end === -1 ? undefined : end)
            .slice(0, 400),
          external,
        },
      ];
    });
  }
}

/** Where the name that ends at `position` starts, `#` included. */
const nameStart = (text: string, position: number) => {
  const line = text.lastIndexOf("\n", position - 1) + 1;
  const name = /#?[\p{ID_Continue}$]*$/u.exec(text.slice(line, position));
  return position - (name?.[0].length ?? 0);
};

const isSubsequence = (needle: string, haystack: string) => {
  if (needle[0] !== haystack[0]) return false;
  let index = 0;
  for (const char of haystack) {
    if (char === needle[index]) index++;
    if (index === needle.length) return true;
  }
  return false;
};
