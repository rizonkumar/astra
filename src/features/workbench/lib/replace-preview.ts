import type { SearchOptions } from "../../../../convex/search";

/**
 * What each match in a result's line becomes, for a search with `query`. A
 * pattern's `$1`, `$&` and `$$` mean what they do in `replaceInFiles` on the
 * server; tests/convex/search.test.ts holds the two together.
 */
export const replacementPreview = (
  query: string,
  { regex, matchCase, wholeWord }: SearchOptions,
  replacement: string,
) => {
  if (!regex || !replacement.includes("$")) return () => replacement;
  const source = wholeWord ? `(?<![\\w$])(?:${query})(?![\\w$])` : query;
  // Matched where the server found it, with the rest of the line around it.
  const matcher = new RegExp(source, matchCase ? "my" : "imy");
  return (line: string, [from, to]: readonly [number, number]) => {
    matcher.lastIndex = from;
    const match = matcher.exec(line);
    const text = match?.[0] ?? line.slice(from, to);
    const groups = match?.slice(1) ?? [];
    return replacement.replace(/\$(\$|&|\d{1,2})/g, (token, ref: string) => {
      if (ref === "$") return "$";
      if (ref === "&") return text;
      const digits =
        Number(ref) > groups.length && ref.length === 2 ? ref[0] : ref;
      const group = Number(digits);
      if (group < 1 || group > groups.length) return token;
      return (groups[group - 1] ?? "") + ref.slice(digits.length);
    });
  };
};
