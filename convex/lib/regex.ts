/**
 * Guard for user-supplied regular expressions. JavaScript's engine
 * backtracks, so a pattern that repeats a repetition (`(a+)+$`) can take
 * exponential time on a long line and stall the query that runs it.
 */

const isDigit = (char: string | undefined) =>
  char !== undefined && char >= "0" && char <= "9";

/** The repetition starting at `index`: how long it is and whether it has no upper bound. */
const repetitionAt = (source: string, index: number) => {
  const char = source[index];
  if (char === "*" || char === "+") return { length: 1, unbounded: true };
  if (char !== "{" || !isDigit(source[index + 1])) return null;
  const end = source.indexOf("}", index);
  if (end === -1) return null;
  const body = source.slice(index + 1, end);
  if (!/^\d+(,\d*)?$/.test(body)) return null;
  // `{n}` and `{n,m}` are bounded; `{n,}` is not.
  return { length: end - index + 1, unbounded: body.endsWith(",") };
};

/**
 * True when a group that itself repeats without bound contains another
 * unbounded repetition, e.g. `(a+)+`, `(a*)*`, `(\w+\s?)*`, `(a{2,})+`.
 */
export const hasNestedRepetition = (source: string) => {
  // One flag per open group: does it contain an unbounded repetition?
  const groups: boolean[] = [];
  let inClass = false;
  for (let i = 0; i < source.length; i++) {
    const char = source[i];
    if (char === "\\") {
      i++;
      continue;
    }
    if (inClass) {
      if (char === "]") inClass = false;
      continue;
    }
    if (char === "[") {
      inClass = true;
      continue;
    }
    if (char === "(") {
      groups.push(false);
      continue;
    }
    if (char === ")") {
      const hasRepetition = groups.pop() ?? false;
      const next = repetitionAt(source, i + 1);
      if (hasRepetition && next?.unbounded) return true;
      if (groups.length > 0 && (hasRepetition || next?.unbounded)) {
        groups[groups.length - 1] = true;
      }
      continue;
    }
    const repetition = repetitionAt(source, i);
    if (repetition) {
      if (repetition.unbounded && groups.length > 0) {
        groups[groups.length - 1] = true;
      }
      i += repetition.length - 1;
    }
  }
  return false;
};
