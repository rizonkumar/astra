import type { Size } from "./zoom";

/** CSS pixels per unit; a percentage or `em` says nothing on its own. */
const UNITS: Record<string, number> = {
  "": 1,
  px: 1,
  pt: 4 / 3,
  pc: 16,
  in: 96,
  cm: 96 / 2.54,
  mm: 96 / 25.4,
  q: 96 / 101.6,
};

const lengthOf = (text: string | undefined) => {
  const match = /^\s*\+?(\d*\.?\d+(?:e[+-]?\d+)?)\s*([a-z%]*)\s*$/i.exec(
    text ?? "",
  );
  const unit = match && UNITS[match[2].toLowerCase()];
  const length = match && unit ? Number(match[1]) * unit : 0;
  return length > 0 && Number.isFinite(length) ? length : null;
};

/** The size a drawing asks for, or null when it doesn't say. */
export const svgSize = (source: string): Size | null => {
  const text = source.replace(/<!--[\s\S]*?-->/g, "");
  const root = /<(?:\w+:)?svg\b((?:[^>"']|"[^"]*"|'[^']*')*)>/i.exec(text)?.[1];
  if (root === undefined) return null;
  const attribute = (name: string) => {
    const match = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(
      root,
    );
    return match?.[1] ?? match?.[2];
  };
  const width = lengthOf(attribute("width"));
  const height = lengthOf(attribute("height"));
  if (width && height) return { width, height };

  const box = attribute("viewBox")
    ?.trim()
    .split(/[\s,]+/)
    .map(Number);
  if (box?.length !== 4 || !(box[2] > 0) || !(box[3] > 0)) return null;
  const ratio = box[2] / box[3];
  if (width) return { width, height: width / ratio };
  if (height) return { width: height * ratio, height };
  return { width: box[2], height: box[3] };
};

/**
 * The drawing as the address of an image. As an image it can't run scripts,
 * load anything or reach the page. Null for text that can't be encoded.
 */
export const svgImageUrl = (source: string) => {
  try {
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(source)}`;
  } catch {
    return null;
  }
};
