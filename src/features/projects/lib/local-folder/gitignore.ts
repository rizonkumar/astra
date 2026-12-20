/**
 * A small `.gitignore` matcher: `*`, `**`, `?`, anchored (`/x`, `a/b`) and
 * directory-only (`x/`) patterns, comments and `!` negation. Enough for the
 * root `.gitignore` of a typical web project; not every git edge case.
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

export type IgnoreMatcher = (path: string, isDir: boolean) => boolean;

/**
 * Returns whether a root-relative path is ignored. Callers that walk the
 * tree check each folder before entering it, so ancestors are covered.
 */
export const parseGitignore = (text: string): IgnoreMatcher => {
  const rules = text
    .split(/\r?\n/)
    .map(parseRule)
    .filter((rule): rule is Rule => rule !== null);
  if (rules.length === 0) return () => false;

  return (path, isDir) => {
    let ignored = false;
    for (const rule of rules) {
      if (rule.dirOnly && !isDir) continue;
      if (rule.regex.test(path)) ignored = !rule.negate;
    }
    return ignored;
  };
};
