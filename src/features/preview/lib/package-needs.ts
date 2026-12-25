/** The parts of a package.json that decide what an install puts in place. */
const FIELDS = [
  "dependencies",
  "devDependencies",
  "optionalDependencies",
  "peerDependencies",
  "overrides",
  "resolutions",
  "pnpm",
  "workspaces",
];

/** How long a package.json must stay as it is before its packages are installed. */
export const INSTALL_DELAY_MS = 1_000;

const sorted = (value: unknown): unknown =>
  value && typeof value === "object" && !Array.isArray(value)
    ? Object.fromEntries(
        Object.entries(value)
          .sort(([a], [b]) => (a < b ? -1 : 1))
          .map(([key, inner]) => [key, sorted(inner)]),
      )
    : value;

/**
 * What a package.json asks to have installed, to compare with an earlier one:
 * a changed script or another order of the same packages is no difference.
 * Null for no file, and for one that can't be read, e.g. half typed.
 */
export const packageNeeds = (packageJson: string | undefined) => {
  if (packageJson === undefined) return null;
  try {
    const parsed = JSON.parse(packageJson) as Record<string, unknown> | null;
    if (!parsed || typeof parsed !== "object") return null;
    return JSON.stringify(FIELDS.map((field) => sorted(parsed[field] ?? {})));
  } catch {
    return null;
  }
};
