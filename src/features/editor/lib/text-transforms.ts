/** What a command does to the lines it is given. */
export type LineTransform =
  "sortAscending" | "sortDescending" | "removeDuplicates" | "join";
/** What a command does to the characters it is given. */
export type CaseTransform = "upper" | "lower" | "camel" | "snake" | "kebab";
export type TextTransform = LineTransform | CaseTransform;

const LINE_TRANSFORMS: ReadonlySet<TextTransform> = new Set<LineTransform>([
  "sortAscending",
  "sortDescending",
  "removeDuplicates",
  "join",
]);

export const isLineTransform = (
  transform: TextTransform,
): transform is LineTransform => LINE_TRANSFORMS.has(transform);

/** "item2" before "item10", and the same order whatever the browser speaks. */
const collator = new Intl.Collator("en", { numeric: true });

export const transformLines = (
  lines: readonly string[],
  transform: LineTransform,
): string[] => {
  switch (transform) {
    case "sortAscending":
      return lines.toSorted(collator.compare);
    case "sortDescending":
      return lines.toSorted((a, b) => collator.compare(b, a));
    case "removeDuplicates":
      return [...new Set(lines)];
    case "join":
      return [
        lines
          .map((line, index) => (index === 0 ? line.trimEnd() : line.trim()))
          .filter((line, index) => index === 0 || line !== "")
          .join(" "),
      ];
  }
};

/** "parseHTMLText_fast" as "parse", "HTML", "Text", "fast". */
const wordsOf = (name: string) =>
  name
    .replace(/(\p{Ll}|\p{N})(\p{Lu})/gu, "$1 $2")
    .replace(/(\p{Lu})(\p{Lu}\p{Ll})/gu, "$1 $2")
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

const capitalised = (word: string) =>
  word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();

/** A name, which may hold - and spaces, with `$` or `_` in front kept. */
const NAME = /([$_]*)([\p{L}\p{N}]+(?:[ _-]+[\p{L}\p{N}]+)*)/gu;

const changeNames = (text: string, change: (words: string[]) => string) =>
  text.replace(
    NAME,
    (_, prefix: string, name: string) => prefix + change(wordsOf(name)),
  );

export const transformCase = (text: string, transform: CaseTransform) => {
  switch (transform) {
    case "upper":
      return text.toUpperCase();
    case "lower":
      return text.toLowerCase();
    case "camel":
      return changeNames(text, (words) =>
        words
          .map((word, index) =>
            index === 0 ? word.toLowerCase() : capitalised(word),
          )
          .join(""),
      );
    case "snake":
      return changeNames(text, (words) => words.join("_").toLowerCase());
    case "kebab":
      return changeNames(text, (words) => words.join("-").toLowerCase());
  }
};
