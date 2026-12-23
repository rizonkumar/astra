import type { RunnerId } from "./runners";

/** The package coverage needs, and adding it when the project lacks it. */

/**
 * Vitest's other provider, coverage-v8, reads V8's inspector. WebContainers
 * have none, and it reports nothing there.
 */
export const COVERAGE_PACKAGE = "@vitest/coverage-istanbul";

export interface CoverageSetup {
  name: string;
  /** The installed Vitest's version: the two must match. */
  version: string;
  /** The project has coverage-v8, which can't work in the browser. */
  hasV8: boolean;
}

type ReadFile = (path: string) => Promise<string>;

const VERSION = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;

const installedVersion = async (read: ReadFile, name: string) => {
  try {
    const { version } = JSON.parse(
      await read(`node_modules/${name}/package.json`),
    ) as { version?: unknown };
    // It becomes part of a command, so it has to look like a version.
    return typeof version === "string" && VERSION.test(version)
      ? version
      : null;
  } catch {
    return null;
  }
};

/**
 * What has to be added first, or null when coverage can run. Without Vitest
 * itself the run goes ahead and says so.
 */
export const findMissingSetup = async (
  runner: RunnerId,
  read: ReadFile,
): Promise<CoverageSetup | null> => {
  // Jest brings its own, and Node has it built in.
  if (runner !== "vitest") return null;
  const [version, istanbul, v8] = await Promise.all(
    ["vitest", COVERAGE_PACKAGE, "@vitest/coverage-v8"].map((name) =>
      installedVersion(read, name),
    ),
  );
  if (!version || istanbul) return null;
  return { name: COVERAGE_PACKAGE, version, hasV8: v8 !== null };
};

export type PackageManager = "npm" | "pnpm" | "yarn";

export const LOCKFILES: Record<PackageManager, string> = {
  npm: "package-lock.json",
  pnpm: "pnpm-lock.yaml",
  yarn: "yarn.lock",
};

/** The one the project's install command uses; it made node_modules. */
export const packageManagerOf = (installCommand?: string): PackageManager => {
  const match = /(?:^|\s)(pnpm|yarn)(?:\s|$)/.exec(installCommand ?? "");
  return (match?.[1] as PackageManager | undefined) ?? "npm";
};

/** Pins the package when Vitest itself is pinned, so they stay together. */
export const addPackageCommand = (
  manager: PackageManager,
  { name, version }: CoverageSetup,
  packageJson: string,
) => {
  let spec: unknown;
  try {
    const parsed = JSON.parse(packageJson);
    spec = parsed.devDependencies?.vitest ?? parsed.dependencies?.vitest;
  } catch {
    // npm says what is wrong with it.
  }
  const pinned = typeof spec === "string" && /^\d/.test(spec);
  const what = `${name}@${version}`;
  if (manager === "npm") {
    return `npm install --save-dev ${pinned ? "--save-exact " : ""}${what}`;
  }
  const exact = manager === "pnpm" ? "--save-exact " : "--exact ";
  return `${manager} add -D ${pinned ? exact : ""}${what}`;
};

/** One edit that turns `before` into `after`; none when they are equal. */
export const editBetween = (before: string, after: string) => {
  if (before === after) return [];
  let from = 0;
  while (from < before.length && before[from] === after[from]) from++;
  let end = 0;
  const most = Math.min(before.length, after.length) - from;
  while (end < most && before.at(-1 - end) === after.at(-1 - end)) end++;
  const to = before.length - end;
  return [
    {
      from,
      to,
      old: before.slice(from, to),
      text: after.slice(from, after.length - end),
    },
  ];
};
