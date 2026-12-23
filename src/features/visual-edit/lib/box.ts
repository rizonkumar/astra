import { SIDES, type Side } from "./types";

/** A value's words, keeping `calc(1px + 2px)` in one piece. */
export const splitValue = (value: string) => {
  const words: string[] = [];
  let depth = 0;
  let word = "";
  for (const char of value.trim()) {
    if (char === "(") depth++;
    if (char === ")") depth--;
    if (/\s/.test(char) && depth === 0) {
      if (word) words.push(word);
      word = "";
    } else word += char;
  }
  if (word) words.push(word);
  return words;
};

/** `padding: 8px 16px` with some sides changed, in as few words as it takes. */
export const rewriteBox = (
  value: string,
  sides: Partial<Record<Side, string>>,
) => {
  const words = splitValue(value);
  if (words.length < 1 || words.length > 4 || /[!/,]/.test(value)) return null;
  // A single `var(--space)` can stand for several sides.
  if (words.some((word) => word.startsWith("var("))) return null;
  const [top, right = top, bottom = top, left = right] = words;
  const now = { top, right, bottom, left, ...sides };
  return joinBox(now);
};

export const joinBox = ({ top, right, bottom, left }: Record<Side, string>) => {
  if (left !== right) return `${top} ${right} ${bottom} ${left}`;
  if (bottom !== top) return `${top} ${right} ${bottom}`;
  return right === top ? top : `${top} ${right}`;
};

/** All four sides, when each of them is given. */
export const wholeBox = (sides: Partial<Record<Side, string>>) =>
  SIDES.every((side) => sides[side] !== undefined)
    ? joinBox(sides as Record<Side, string>)
    : null;

/** `px` written the way `like` is: "1.5rem" stays in rem. */
export const inUnitOf = (like: string | null, css: string, rootPx: number) => {
  const px = /^(-?[\d.]+)px$/.exec(css);
  if (!px || !like || !/^-?[\d.]+rem$/.test(like.trim())) return css;
  const rem = Number((Number(px[1]) / rootPx).toFixed(4));
  return rem === 0 ? "0" : `${rem}rem`;
};
