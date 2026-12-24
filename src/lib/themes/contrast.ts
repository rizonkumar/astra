/**
 * WCAG contrast for the colour formats theme palettes use (hex and oklch).
 * Used by the contrast check script (`npm run check:themes`).
 */

type Rgb = [number, number, number];

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

const parseHex = (value: string): Rgb | null => {
  const hex = value.slice(1);
  const full =
    hex.length === 3 || hex.length === 4
      ? hex
          .slice(0, 3)
          .split("")
          .map((digit) => digit + digit)
          .join("")
      : hex.slice(0, 6);
  if (!/^[0-9a-f]{6}$/i.test(full)) return null;
  return [0, 2, 4].map(
    (at) => parseInt(full.slice(at, at + 2), 16) / 255,
  ) as Rgb;
};

const linearToSrgb = (value: number) =>
  value <= 0.0031308 ? 12.92 * value : 1.055 * value ** (1 / 2.4) - 0.055;

const parseOklch = (value: string): Rgb | null => {
  const match = /oklch\(\s*([\d.]+)(%?)\s+([\d.]+)\s+([\d.]+)/i.exec(value);
  if (!match) return null;
  const lightness = Number(match[1]) / (match[2] ? 100 : 1);
  const chroma = Number(match[3]);
  const hue = (Number(match[4]) * Math.PI) / 180;
  const a = chroma * Math.cos(hue);
  const b = chroma * Math.sin(hue);
  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ].map((channel) => clamp01(linearToSrgb(channel))) as Rgb;
};

/** sRGB channels in 0–1, or null for a format this doesn't read. */
export const parseColor = (value: string): Rgb | null => {
  const trimmed = value.trim();
  if (trimmed.startsWith("#")) return parseHex(trimmed);
  if (trimmed.startsWith("oklch(")) return parseOklch(trimmed);
  return null;
};

/** sRGB channels in 0–1 as "#rrggbb". */
export const toHex = (channels: readonly number[]) =>
  `#${channels
    .map((channel) =>
      Math.round(channel * 255)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;

/** `share` (0–1) of `color` over `base`, as hex. */
export const mix = (color: string, base: string, share: number) => {
  const over = parseColor(color);
  const under = parseColor(base);
  if (!over || !under) return base;
  return toHex(under.map((value, at) => value + (over[at] - value) * share));
};

const toLinear = (channel: number) =>
  channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;

export const luminance = ([r, g, b]: Rgb) =>
  0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);

/** WCAG 2 contrast ratio between two colours (1–21). */
export const contrastRatio = (foreground: string, background: string) => {
  const fg = parseColor(foreground);
  const bg = parseColor(background);
  if (!fg || !bg) return Number.NaN;
  const [light, dark] = [luminance(fg), luminance(bg)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
};
