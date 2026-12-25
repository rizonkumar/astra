/**
 * A small `.gitignore` matcher: `*`, `**`, `?`, anchored (`/x`, `a/b`) and
 * directory-only (`x/`) patterns, comments and `!` negation, in the root and
 * in folders. Enough for a typical web project; not every git edge case.
 */

interface Rule {
  regex: RegExp;
  negate: boolean;
  dirOnly: boolean;
}

const escape = (char: string) => char.replace(/[.+^${}()|[\]\\]/g, "\\$&");

const globToRegex = (glob: string, anchored: boolean) => {
  let source = "";
  for (let i = 0; i < glob.length; i += 1) {
    const char = glob[i];
    if (char === "*") {
      if (glob[i + 1] === "*") {
        // "**/" matches zero or more folders; a trailing "**" matches anything.
        const slash = glob[i + 2] === "/";
        source += slash ? "(?:.*/)?" : ".*";
        i += slash ? 2 : 1;
      } else {
        source += "[^/]*";
      }
    } else if (char === "?") {
      source += "[^/]";
    } else {
      source += escape(char);
    }
  }
  return new RegExp(`${anchored ? "^" : "(?:^|/)"}${source}$`);
};

const parseRule = (line: string): Rule | null => {
  let pattern = line.trimEnd();
  if (!pattern || pattern.startsWith("#")) return null;
  const negate = pattern.startsWith("!");
  if (negate) pattern = pattern.slice(1);
  if (pattern.startsWith("\\")) pattern = pattern.slice(1);
  const dirOnly = pattern.endsWith("/");
  if (dirOnly) pattern = pattern.slice(0, -1);
  if (!pattern) return null;
  const anchored = pattern.includes("/");
  if (pattern.startsWith("/")) pattern = pattern.slice(1);
  return { regex: globToRegex(pattern, anchored), negate, dirOnly };
};

/** Says of a path whether it is ignored; undefined when no rule is about it. */
const parseRules = (text: string) => {
  const rules = text
    .split(/\r?\n/)
    .map(parseRule)
    .filter((rule): rule is Rule => rule !== null);

  return (path: string, isDir: boolean) => {
    let ignored: boolean | undefined;
    for (const rule of rules) {
      if (rule.dirOnly && !isDir) continue;
      if (rule.regex.test(path)) ignored = !rule.negate;
    }
    return ignored;
  };
};

export type IgnoreMatcher = (path: string, isDir: boolean) => boolean;

/**
 * Returns whether a root-relative path is ignored. Callers that walk the
 * tree check each folder before entering it, so ancestors are covered.
 */
export const parseGitignore = (text: string): IgnoreMatcher => {
  const matches = parseRules(text);
  return (path, isDir) => matches(path, isDir) ?? false;
};

/**
 * The `.gitignore` files of a whole folder, added as they are found. Each is
 * about what is in its own folder ("" for the root), and the closest to a path
 * that has a rule for it decides.
 */
export const gitignores = () => {
  const byFolder = new Map<string, ReturnType<typeof parseRules>>();
  const ignored: IgnoreMatcher = (path, isDir) => {
    let folder = path;
    while (folder) {
      folder = folder.slice(0, Math.max(0, folder.lastIndexOf("/")));
      const inside = folder ? path.slice(folder.length + 1) : path;
      const verdict = byFolder.get(folder)?.(inside, isDir);
      if (verdict !== undefined) return verdict;
    }
    return false;
  };
  return {
    add: (folder: string, text: string) =>
      void byFolder.set(folder, parseRules(text)),
    ignored,
  };
};
