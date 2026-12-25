import { cutText } from "../../../../convex/lib/text";
import { isCodeFile, isIgnoredPath, isServiceFile } from "./code-files";
import { PackageTypes, type TypesFs } from "./package-types";
import type { SourceText, TsApi, TsDiagnostic, TsMethod } from "./protocol";

/** Generated bundles and data dumps aren't worth checking. */
const MAX_FILE_CHARS = 500_000;
/** Files that didn't change are checked too, as long as this lasts. */
const TIME_LIMIT_MS = 20_000;
/** Cannot find module / side-effect import. */
const IMPORT_CODES = new Set([2307, 2882]);

type Files = ReadonlyMap<string, string>;

/** The language service, in its worker or driven directly by a test. */
type Call = <M extends TsMethod>(
  method: M,
  ...args: Parameters<TsApi[M]>
) => Promise<ReturnType<TsApi[M]>>;

export interface CodeError extends Pick<
  TsDiagnostic,
  "line" | "column" | "code" | "message"
> {
  path: string;
}

export interface CodeCheckInput {
  /** The code as it is now, and as it was before the change. */
  now: Files;
  before: Files;
  /** Paths that changed, checked first. */
  changed: ReadonlySet<string>;
  /** The container's files, once packages are installed there. */
  fs: TypesFs | null;
}

export interface CodeCheckResult {
  /** Errors that weren't there before. */
  errors: CodeError[];
  /** False when only errors that hold without package types were looked for. */
  typed: boolean;
  /** False when time ran out before every other file was checked. */
  complete: boolean;
}

const serviceFiles = (files: Files) =>
  new Map(
    [...files].filter(
      ([path, text]) =>
        isServiceFile(path) &&
        !isIgnoredPath(path) &&
        text.length <= MAX_FILE_CHARS,
    ),
  );

const declaredPackages = (files: Files) => {
  try {
    const { dependencies, devDependencies } = JSON.parse(
      files.get("package.json") ?? "{}",
    ) as Record<string, Record<string, string> | undefined>;
    return new Set(Object.keys({ ...dependencies, ...devDependencies }));
  } catch {
    return new Set<string>();
  }
};

/** An import of a stylesheet, image or component file, which a bundler handles. */
export const isAssetImport = ({ code, message }: TsDiagnostic) => {
  if (!IMPORT_CODES.has(code)) return false;
  const specifier = /'([^']+)'/.exec(message)?.[1] ?? "";
  return (
    /\.\w+$/.test(specifier) && !/\.(?:[cm]?[jt]sx?|json)$/.test(specifier)
  );
};

/**
 * Finds the type errors a change brought in, by checking the code as it is
 * now and, where that has errors, as it was before. Keeps the service's files
 * between checks, so a second one is quick.
 */
export class CodeChecker {
  private sent = new Map<string, string>();
  private types: PackageTypes | null = null;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly call: Call,
    private readonly timeLimitMs = TIME_LIMIT_MS,
  ) {}

  /** Runs after any earlier check: they share the service's files. */
  check = (input: CodeCheckInput): Promise<CodeCheckResult> => {
    const result = this.queue.then(() => this.run(input));
    this.queue = result.catch(() => undefined);
    return result;
  };

  private async run({
    now,
    before,
    changed,
    fs,
  }: CodeCheckInput): Promise<CodeCheckResult> {
    const deadline = Date.now() + this.timeLimitMs;
    const current = serviceFiles(now);
    await this.show(current);
    const typed = await this.loadPackages(current, fs);

    const paths = [...current.keys()].filter(isCodeFile);
    const found = new Map<string, CodeError[]>();
    let complete = true;
    const ordered = [
      ...paths.filter((path) => changed.has(path)),
      ...paths.filter((path) => !changed.has(path)),
    ];
    for (const path of ordered) {
      if (!changed.has(path) && Date.now() > deadline) {
        complete = false;
        break;
      }
      const errors = await this.errorsIn(path);
      if (errors.length > 0) found.set(path, errors);
    }
    if (found.size === 0) return { errors: [], typed, complete };

    const previous = serviceFiles(before);
    await this.show(previous);
    const errors: CodeError[] = [];
    for (const [path, list] of found) {
      const known = new Map<string, number>();
      if (previous.has(path)) {
        for (const error of await this.errorsIn(path)) {
          const key = `${error.code} ${error.message}`;
          known.set(key, (known.get(key) ?? 0) + 1);
        }
      }
      for (const error of list) {
        const key = `${error.code} ${error.message}`;
        const left = known.get(key) ?? 0;
        if (left > 0) known.set(key, left - 1);
        else errors.push(error);
      }
    }
    return { errors, typed, complete };
  }

  private async errorsIn(path: string): Promise<CodeError[]> {
    const found = await this.call("diagnostics", path);
    return found
      .filter((item) => item.severity === "error" && !isAssetImport(item))
      .map(({ line, column, code, message }) => ({
        path,
        line,
        column,
        code,
        message,
      }));
  }

  /** Makes the service see exactly these project files. */
  private async show(files: Map<string, string>) {
    const changes: SourceText[] = [];
    for (const path of this.sent.keys()) {
      if (!files.has(path)) changes.push({ path, text: null });
    }
    for (const [path, text] of files) {
      if (this.sent.get(path) !== text) changes.push({ path, text });
    }
    this.sent = files;
    if (changes.length > 0) await this.call("setFiles", changes);
  }

  /**
   * Loads the types of the packages the code uses. False when some can't be
   * had yet: a missing type would show up as errors that aren't real. A
   * project without a tsconfig isn't type-checked by its author either.
   */
  private async loadPackages(files: Map<string, string>, fs: TypesFs | null) {
    if (!fs) {
      await this.call("setPackages", [], false);
      return false;
    }
    this.types ??= new PackageTypes(fs);
    this.types.retryMissing();
    const needed = await this.call("neededPackages");
    const loaded = await this.types.load(needed);
    const declared = declaredPackages(files);
    const types = this.types;
    const typed =
      files.has("tsconfig.json") &&
      [...declared].every((name) => !needed.includes(name) || types.has(name));
    await this.call("setPackages", loaded, typed);
    return typed;
  }
}

const MAX_LISTED = 30;
const MAX_MESSAGE_CHARS = 500;

/** The result as the agent and the work log read it. */
export const describeCodeCheck = ({
  errors,
  typed,
  complete,
}: CodeCheckResult) =>
  [
    ...errors
      .slice(0, MAX_LISTED)
      .map(({ path, line, column, code, message }) => {
        const text = message.replace(/\s*\n\s*/g, " ");
        return `${path}:${line}:${column} TS${code}: ${
          text.length > MAX_MESSAGE_CHARS
            ? `${cutText(text, 0, MAX_MESSAGE_CHARS)}…`
            : text
        }`;
      }),
    errors.length > MAX_LISTED && `… and ${errors.length - MAX_LISTED} more`,
    !typed &&
      "Checked without package types: only syntax, unknown names and missing files.",
    !complete &&
      "Large project: only the changed files and some others were checked.",
  ]
    .filter(Boolean)
    .join("\n");
