import type { PageElement } from "./page-element";
import type { Changes, StyleProperty } from "./types";

/** What the element has now, with the changes on top. */
export const currentValue = (
  element: PageElement,
  { styles }: Changes,
  property: StyleProperty,
) => styles[property]?.css ?? element.styles[property] ?? "";

const NUMBER = /^(-?(?:\d+\.?\d*|\.\d+))(px|rem|em|%)?$/;

const tidy = (value: number) => String(Math.round(value * 100) / 100);

/** "16px" is shown as "16"; other units stay. */
export const showLength = (css: string) => {
  const [first] = css.trim().split(/\s+/);
  const match = NUMBER.exec(first);
  if (!match) return first;
  const unit = match[2] === "px" ? "" : (match[2] ?? "");
  return `${tidy(Number(match[1]))}${unit}`;
};

export interface LengthLimits {
  /** Padding can't be negative; margins can. */
  min: number;
  max?: number;
  allowAuto?: boolean;
}

/** What was typed, as CSS; null when it isn't a length. */
export const readLength = (
  typed: string,
  { min, max = 9_999, allowAuto = false }: LengthLimits,
) => {
  const text = typed.trim().toLowerCase();
  if (allowAuto && text === "auto") return text;
  const match = NUMBER.exec(text);
  if (!match) return null;
  const value = Number(match[1]);
  if (value < min || value > max) return null;
  return `${tidy(value)}${match[2] ?? "px"}`;
};

/** One arrow key: a pixel or a percent, or a sixteenth of a rem or em. */
export const nudgeLength = (
  css: string,
  steps: number,
  { min, max = 9_999 }: LengthLimits,
) => {
  const match = NUMBER.exec(css.trim().split(/\s+/)[0]);
  const unit = match?.[2] ?? "px";
  const step = unit === "rem" || unit === "em" ? 1 / 16 : 1;
  const value = (match ? Number(match[1]) : 0) + steps * step;
  const kept = Math.min(max, Math.max(min, value));
  return `${Math.round(kept * 10_000) / 10_000}${unit}`;
};

/** The browser's words for the sides, as the panel's buttons name them. */
export const readAlign = (css: string) =>
  /right$|^end$/.test(css)
    ? "right"
    : /center$/.test(css)
      ? "center"
      : css === "justify"
        ? css
        : "left";
