/** Reading npm version ranges, as far as the Packages view needs it. */

type Numbers = [major: number, minor: number, patch: number];

interface Version {
  numbers: Numbers;
  /** "beta.2"; empty for a release. */
  pre: string;
}

const VERSION =
  /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/;

const parseVersion = (text: string): Version | null => {
  const match = VERSION.exec(text);
  return (
    match && {
      numbers: [Number(match[1]), Number(match[2]), Number(match[3])],
      pre: match[4] ?? "",
    }
  );
};

const comparePre = (a: string, b: string) => {
  if (a === b) return 0;
  // A release comes after its own pre-releases.
  if (!a || !b) return a ? -1 : 1;
  const [left, right] = [a.split("."), b.split(".")];
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    const [x, y] = [left[i], right[i]];
    if (x === y) continue;
    if (x === undefined || y === undefined) return x === undefined ? -1 : 1;
    const [m, n] = [/^\d+$/.test(x), /^\d+$/.test(y)];
    if (m && n) return Number(x) - Number(y);
    if (m !== n) return m ? -1 : 1;
    return x < y ? -1 : 1;
  }
  return 0;
};

const compare = (a: Version, b: Version) => {
  for (let i = 0; i < 3; i++) {
    if (a.numbers[i] !== b.numbers[i]) return a.numbers[i] - b.numbers[i];
  }
  return comparePre(a.pre, b.pre);
};

/** Newest first; what isn't a version is left out. */
export const sortVersions = (versions: string[]) =>
  versions
    .flatMap((text) => {
      const version = parseVersion(text);
      return version ? [{ text, version }] : [];
    })
    .sort((a, b) => compare(b.version, a.version))
    .map(({ text }) => text);

interface SimpleRange {
  operator: "^" | "~" | "";
  /** As many of the three as were written: `^4` has one. */
  parts: number[];
  pre: string;
  /** "=" or "v" in front, kept when it is changed. */
  prefix: string;
}

const SIMPLE =
  /^([\^~=v]*)\s*(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:-([0-9A-Za-z.-]+))?$/;

/** `^1.2.3`, `~1.2`, `1.2.3`; null for anything with more to it. */
const parseRange = (range: string): SimpleRange | null => {
  // A ".x" at the end says the same as leaving it out.
  const match = SIMPLE.exec(range.trim().replace(/(?:\.[x*])+$/i, ""));
  if (!match) return null;
  const [, prefix, ...rest] = match;
  const parts = rest.slice(0, 3).filter(Boolean).map(Number);
  return {
    prefix,
    operator: prefix.startsWith("^") ? "^" : prefix.startsWith("~") ? "~" : "",
    parts,
    pre: rest[3] ?? "",
  };
};

const lowest = ({ parts, pre }: SimpleRange): Version => ({
  numbers: [parts[0], parts[1] ?? 0, parts[2] ?? 0],
  pre,
});

/** How many of the leading numbers a version must share with the range. */
const fixedParts = ({ operator, parts }: SimpleRange) => {
  if (!operator) return parts.length;
  if (operator === "~") return Math.min(2, parts.length);
  const first = parts.findIndex((part) => part > 0);
  return first === -1 ? parts.length : first + 1;
};

/** Whether the range takes the version; null when that can't be told here. */
export const rangeTakes = (range: string, version: string) => {
  const wanted = parseRange(range);
  const given = parseVersion(version);
  if (!wanted || !given) return null;
  const base = lowest(wanted);
  // Pre-releases only count for a range that names one of the same version.
  if (
    given.pre &&
    !(wanted.pre && base.numbers.join() === given.numbers.join())
  ) {
    return false;
  }
  const isExact = !wanted.operator && wanted.parts.length === 3;
  if (isExact) return compare(given, base) === 0;
  return (
    compare(given, base) >= 0 &&
    wanted.parts
      .slice(0, fixedParts(wanted))
      .every((part, index) => part === given.numbers[index])
  );
};

/** Comes from the npm registry, and not from a folder, Git or an address. */
export const isRegistryRange = (range: string) => !/[:/]/.test(range);

/**
 * The range that asks for `latest` in the way this one is written (`^4` stays
 * a major), or null when there is nothing newer to ask for.
 */
export const updateFor = (range: string, latest: string) => {
  const current = isRegistryRange(range) ? parseRange(range) : null;
  const newest = parseVersion(latest);
  if (!current || !newest) return null;
  const { parts, prefix } = current;
  const short = newest.numbers.slice(0, parts.length);
  const isNewer =
    parts.length === 3
      ? compare(newest, lowest(current)) > 0
      : short.join() !== parts.join() && compare(newest, lowest(current)) > 0;
  if (!isNewer) return null;
  return parts.length === 3 ? `${prefix}${latest}` : prefix + short.join(".");
};

/** The first characters a range starts with, for another version of it. */
export const prefixOf = (range: string) => parseRange(range)?.prefix ?? "^";

/** The named versions to pick from: the latest, then the newest others. */
export const versionChoices = (tags: Record<string, string>, max = 4) => {
  const { latest, ...rest } = tags;
  const others = sortVersions([...new Set(Object.values(rest))]).filter(
    (version) => version !== latest,
  );
  return [...(latest ? [latest] : []), ...others]
    .slice(0, max)
    .map((version) => ({
      version,
      tag: Object.keys(tags).find((tag) => tags[tag] === version)!,
    }));
};

/** What is wrong with the way a range is written, or null. */
export const rangeError = (range: string) => {
  const text = range.trim();
  if (!text) return "Give it a version, like ^1.2.3";
  return text.length > 300 || /["\\\u0000-\u001f]/.test(text)
    ? "That isn't a version npm can read"
    : null;
};

/** The version npm must have for a full range such as `^1.2.3`; null for others. */
export const namedVersion = (range: string) => {
  const parsed = parseRange(range);
  if (!isRegistryRange(range) || parsed?.parts.length !== 3) return null;
  return parsed.parts.join(".") + (parsed.pre && `-${parsed.pre}`);
};
