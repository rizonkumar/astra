/**
 * Guard for user-supplied regular expressions. JavaScript's engine
 * backtracks, so a pattern that repeats a repetition (`(a+)+$`) can take
 * exponential time on a long line and stall the query that runs it. This is
 * a best-effort heuristic, not a proof of safety: it rejects the usual
 * catastrophic shapes (see `hasNestedRepetition`) and may refuse a few safe
 * patterns.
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

type Group = {
  /** Contains an unbounded repetition, directly or in a nested group. */
  unbounded: boolean;
  /** Has two alternatives that can start with the same character, directly or in a nested group. */
  alternation: boolean;
  /** First atom of each alternative seen so far. */
  firsts: string[];
  /** The next atom starts a new alternative. */
  expectFirst: boolean;
  /** 1-based capture number, or null for `(?:...)`, lookarounds, etc. */
  capture: number | null;
};

const isClassLike = (atom: string) => /^(\\[wdsWDS]|\[)/.test(atom);

/** Both atoms could match the same character, so splitting a run between them is ambiguous. */
const overlaps = (a: string, b: string) =>
  a === b || a === "." || b === "." || (isClassLike(a) && isClassLike(b));

/** Two alternatives starting with these atoms could both match the same text. */
const startsOverlap = (a: string, b: string) =>
  a === b ||
  [a, b].some((atom) => atom === "." || atom === "(" || atom === "") ||
  (isClassLike(a) && (isClassLike(b) || b.length === 1)) ||
  (isClassLike(b) && a.length === 1);

/** The end index of the `[...]` class starting at `index`. */
const classEnd = (source: string, index: number) => {
  let i = index + 1;
  if (source[i] === "^") i++;
  if (source[i] === "]") i++;
  for (; i < source.length; i++) {
    if (source[i] === "\\") i++;
    else if (source[i] === "]") return i;
  }
  return source.length - 1;
};

/** 1 when the repetition ending at `last` carries a lazy `?` or possessive `+` suffix. */
const lazySuffix = (source: string, last: number) =>
  source[last + 1] === "?" || source[last + 1] === "+" ? 1 : 0;

/**
 * True for the patterns that make a backtracking engine blow up:
 * - a group repeated without bound that holds another unbounded repetition
 *   or overlapping alternatives: `(a+)+`, `(a*)*`, `(\w+\s?)*`, `(a|a)+`, `(a|aa)*`;
 * - three or more adjacent unbounded repeats of overlapping atoms: `.*.*.*x`;
 * - a backreference to a group that is repeated, or whose body repeats and
 *   which is itself repeated: `(a+)\1+`.
 */
export const hasNestedRepetition = (source: string) => {
  const groups: Group[] = [];
  // Per capture number: its group, and whether it was repeated without bound.
  const captures: Group[] = [];
  const repeatedCaptures = new Set<number>();
  const names = new Map<string, number>();
  // Consecutive unbounded-repeated atoms, e.g. `.*\w+.*`.
  let run: string[] = [];

  const markTop = (key: "unbounded" | "alternation") => {
    if (groups.length > 0) groups[groups.length - 1][key] = true;
  };

  /** Records how the current alternative of the innermost group begins. */
  const noteStart = (atom: string) => {
    const top = groups[groups.length - 1];
    if (!top?.expectFirst) return;
    top.expectFirst = false;
    if (top.firsts.some((first) => startsOverlap(first, atom))) {
      top.alternation = true;
    }
    top.firsts.push(atom);
  };

  for (let i = 0; i < source.length; i++) {
    const char = source[i];
    let atom: string;
    let end = i;
    let backreference: number | undefined;

    if (char === "|") {
      noteStart("");
      const top = groups[groups.length - 1];
      if (top) top.expectFirst = true;
      run = [];
      continue;
    }
    if (char === "(") {
      noteStart("(");
      let capture: number | null = null;
      let skip = 0;
      if (source[i + 1] === "?") {
        const named = /^\?<([A-Za-z_$][\w$]*)>/.exec(source.slice(i + 1));
        if (named) {
          capture = captures.length + 1;
          names.set(named[1], capture);
          skip = named[0].length;
        } else {
          skip = /^\?<[=!]/.test(source.slice(i + 1)) ? 3 : 2;
        }
      } else {
        capture = captures.length + 1;
      }
      const group: Group = {
        unbounded: false,
        alternation: false,
        firsts: [],
        expectFirst: true,
        capture,
      };
      if (capture !== null) captures[capture - 1] = group;
      groups.push(group);
      run = [];
      i += skip;
      continue;
    }
    if (char === ")") {
      noteStart("");
      const group = groups.pop();
      if (!group) continue;
      const repetition = repetitionAt(source, i + 1);
      const repeated = repetition?.unbounded ?? false;
      if (repeated && (group.unbounded || group.alternation)) return true;
      if (repeated && group.capture !== null) {
        repeatedCaptures.add(group.capture);
      }
      if (groups.length > 0) {
        const parent = groups[groups.length - 1];
        parent.unbounded ||= group.unbounded || repeated;
        parent.alternation ||= group.alternation;
      }
      run = [];
      if (repetition)
        i += repetition.length + lazySuffix(source, i + repetition.length);
      continue;
    }

    if (char === "[") {
      end = classEnd(source, i);
      atom = source.slice(i, end + 1);
    } else if (char === "\\") {
      const next = source[i + 1];
      const digits = /^[1-9]\d*/.exec(source.slice(i + 1));
      const named = /^k<([^>]+)>/.exec(source.slice(i + 1));
      if (digits) {
        backreference = Number(digits[0]);
        end = i + digits[0].length;
      } else if (named) {
        backreference = names.get(named[1]);
        end = i + named[0].length;
      } else {
        end = i + 1;
      }
      atom = source.slice(i, end + 1);
      if (next === undefined) atom = char;
    } else {
      atom = char;
    }

    noteStart(atom);
    const repetition = repetitionAt(source, end + 1);
    const unbounded = repetition?.unbounded ?? false;

    if (backreference !== undefined) {
      const target = captures[backreference - 1];
      if (repeatedCaptures.has(backreference)) return true;
      if (target?.unbounded && unbounded) return true;
    }

    if (unbounded) {
      markTop("unbounded");
      if (run.length > 0 && !overlaps(run[run.length - 1], atom)) run = [];
      run.push(atom);
      if (run.length >= 3) return true;
    } else {
      run = [];
    }
    const length = repetition?.length ?? 0;
    i = end + length + (repetition ? lazySuffix(source, end + length) : 0);
  }
  return false;
};
