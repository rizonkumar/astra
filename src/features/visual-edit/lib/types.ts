/** Properties the panel can change, as CSS names them. */
export const SIDES = ["top", "right", "bottom", "left"] as const;
export type Side = (typeof SIDES)[number];

export const STYLE_PROPERTIES = [
  "color",
  "background-color",
  "border-color",
  "font-size",
  "font-weight",
  "text-align",
  "border-radius",
  "padding-top",
  "padding-right",
  "padding-bottom",
  "padding-left",
  "margin-top",
  "margin-right",
  "margin-bottom",
  "margin-left",
] as const;
export type StyleProperty = (typeof STYLE_PROPERTIES)[number];

export interface StyleValue {
  /** What the browser shows, e.g. "#ff0000" or "18px". */
  css: string;
  /** The theme colour it came from: a Tailwind name or "--accent". */
  token?: string;
  /** What the page shows for it, when it knows the theme better than Flint. */
  live?: string;
}

export interface Changes {
  text?: string;
  styles: Partial<Record<StyleProperty, StyleValue>>;
}

/** Said to the user as it is. */
export class CannotEdit extends Error {}

export const PROPERTY_LABELS: Record<StyleProperty, string> = {
  color: "text colour",
  "background-color": "background",
  "border-color": "border colour",
  "font-size": "font size",
  "font-weight": "font weight",
  "text-align": "alignment",
  "border-radius": "radius",
  "padding-top": "top padding",
  "padding-right": "right padding",
  "padding-bottom": "bottom padding",
  "padding-left": "left padding",
  "margin-top": "top margin",
  "margin-right": "right margin",
  "margin-bottom": "bottom margin",
  "margin-left": "left margin",
};

/** "padding" and its side for a box property, else null. */
export const boxOf = (property: StyleProperty) => {
  const match = /^(padding|margin)-(\w+)$/.exec(property);
  return match
    ? { box: match[1] as "padding" | "margin", side: match[2] as Side }
    : null;
};

const COLOR =
  /^(?:#[\da-f]{3,8}|(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\([\w\s.,%/+-]*\)|var\(--[\w-]+\)|transparent|currentcolor|[a-z]{3,20})$/i;
const LENGTH = /^-?(?:\d+\.?\d*|\.\d+)(?:px|rem|em|%)?$|^auto$/;

/** Only plain values go into a file: nothing that could end a declaration. */
export const isSafeValue = (property: StyleProperty, css: string) => {
  if (/color$/.test(property)) return COLOR.test(css);
  if (property === "text-align") {
    return /^(?:left|center|right|justify)$/.test(css);
  }
  if (property === "font-weight") return /^[1-9]\d{0,3}$/.test(css);
  return LENGTH.test(css);
};
