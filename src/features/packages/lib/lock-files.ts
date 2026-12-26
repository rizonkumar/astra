import { packageManagerOf } from "@/features/test-runner/lib/coverage-setup";

import { readPackages, type ListedPackage } from "./manifest";

/**
 * A lock file says exactly which versions an install uses, so it has to
 * follow package.json: `npm ci`, which most hosts deploy with, refuses to run
 * when the two don't agree.
 */

export type LockKind = "npm" | "pnpm" | "yarn" | "bun";

const LOCKS: { path: string; kind: LockKind }[] = [
  { path: "package-lock.json", kind: "npm" },
  { path: "pnpm-lock.yaml", kind: "pnpm" },
  { path: "yarn.lock", kind: "yarn" },
  { path: "bun.lock", kind: "bun" },
];

export interface LockFile {
  path: string;
  kind: LockKind;
  text: string;
}

/** The project's lock file; with several, the one its install command uses. */
export const findLock = (
  files: ReadonlyMap<string, string>,
  installCommand?: string,
): LockFile | null => {
  const found = LOCKS.flatMap((lock) => {
    const text = files.get(lock.path);
    return text === undefined ? [] : [{ ...lock, text }];
  });
  const used = packageManagerOf(installCommand);
  return found.find(({ kind }) => kind === used) ?? found[0] ?? null;
};

type Ranges = Map<string, string>;
type Tables = Partial<Record<string, Record<string, string>>>;

const collect = (tables: Tables): Ranges =>
  new Map(
    ["dependencies", "devDependencies"].flatMap((section) =>
      Object.entries(tables[section] ?? {}),
    ),
  );

const npmRanges = (text: string) => {
  const { packages } = JSON.parse(text) as { packages?: { ""?: Tables } };
  return packages?.[""] ? collect(packages[""]) : null;
};

const bunRanges = (text: string) => {
  // Bun writes a comma after the last item of a list.
  const { workspaces } = JSON.parse(text.replace(/,(\s*[}\]])/g, "$1")) as {
    workspaces?: { ""?: Tables };
  };
  return workspaces?.[""] ? collect(workspaces[""]) : null;
};

const unquote = (text: string) => text.trim().replace(/^(['"])(.*)\1$/, "$2");

/** pnpm writes what package.json asked for as `specifier`, per project folder. */
const pnpmRanges = (text: string) => {
  const lines = text.split(/\r?\n/);
  const importers = lines.indexOf("importers:");
  const indent = importers === -1 ? 0 : 4;
  let from = 0;
  if (importers !== -1) {
    from = lines.indexOf("  .:", importers) + 1;
    if (from === 0) return null;
  }
  const ranges: Ranges = new Map();
  let inSection = false;
  let name = "";
  for (const line of lines.slice(from)) {
    if (!line.trim()) continue;
    const depth = line.length - line.trimStart().length;
    if (depth < indent) break;
    const [, key, value] =
      /^\s*('[^']*'|"[^"]*"|[^:]+):\s*(.*)$/.exec(line) ?? [];
    if (key === undefined) continue;
    if (depth === indent) {
      inSection = key === "dependencies" || key === "devDependencies";
    } else if (inSection && depth === indent + 2) name = unquote(key);
    else if (inSection && depth === indent + 4 && key === "specifier") {
      ranges.set(name, unquote(value));
    }
  }
  return ranges;
};

const isBerry = (text: string) => text.includes("\n__metadata:");

/** Yarn's lock file has one heading for all ranges a version was found for. */
const yarnHas = (text: string, { name, range }: ListedPackage) => {
  const wanted = isBerry(text) && !range.includes(":") ? `npm:${range}` : range;
  return text
    .split("\n")
    .filter((line) => /^["\w@]/.test(line) && line.trimEnd().endsWith(":"))
    .some((line) =>
      line
        .trimEnd()
        .slice(0, -1)
        .replaceAll('"', "")
        .split(", ")
        .includes(`${name}@${wanted}`),
    );
};

/**
 * Whether the lock file is behind package.json; null when it can't be told
 * (either can't be read, or it is of an old kind that doesn't say).
 */
export const isLockStale = ({ kind, text }: LockFile, manifest: string) => {
  const packages = readPackages(manifest);
  if (!packages) return null;
  try {
    if (kind === "yarn") return packages.some((one) => !yarnHas(text, one));
    const ranges =
      kind === "npm"
        ? npmRanges(text)
        : kind === "pnpm"
          ? pnpmRanges(text)
          : bunRanges(text);
    if (!ranges) return null;
    const names = new Set(packages.map(({ name }) => name));
    return (
      packages.some(({ name, range }) => ranges.get(name) !== range) ||
      [...ranges.keys()].some((name) => !names.has(name))
    );
  } catch {
    return null;
  }
};

/** Why Flint can't bring it up to date in the browser; null when it can. */
export const cannotUpdate = (
  { kind, text }: LockFile,
  manifest: string,
  files: ReadonlyMap<string, string>,
) => {
  if (kind === "bun") return "Run “bun install” on your computer to update it.";
  if (kind === "yarn" && isBerry(text)) {
    return "Run “yarn install” on your computer to update it.";
  }
  // Its lock file covers folders the copy it is made in doesn't have.
  if (/"workspaces"\s*:/.test(manifest) || files.has("pnpm-workspace.yaml")) {
    return `The project has workspaces. Run “${kind} install” on your computer to update it.`;
  }
  return null;
};

/** Writes only the lock file; Yarn 1 has no such option and installs. */
export const LOCK_COMMANDS: Record<Exclude<LockKind, "bun">, string> = {
  npm: "npm install --package-lock-only --ignore-scripts --no-audit --no-fund",
  pnpm: "pnpm install --lockfile-only --ignore-scripts --ignore-workspace --no-frozen-lockfile",
  yarn: "yarn install --ignore-scripts --non-interactive --no-progress",
};

const formatOf = ({ kind, text }: Pick<LockFile, "kind" | "text">) => {
  if (kind === "npm") return /"lockfileVersion"\s*:\s*(\d+)/.exec(text)?.[1];
  if (kind === "pnpm")
    return /^lockfileVersion:\s*['"]?([\d.]+)/m.exec(text)?.[1];
  return "1";
};

/** The browser's package manager may write a format the project's can't read. */
export const isSameFormat = (lock: LockFile, updated: string) =>
  formatOf(lock) === formatOf({ kind: lock.kind, text: updated });
