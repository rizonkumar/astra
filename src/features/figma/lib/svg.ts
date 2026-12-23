/** Checks an SVG before it becomes a file of the project. */

/** An icon or a logo; larger ones are better as a PNG. */
export const MAX_SVG_BYTES = 200 * 1024;

const ACTIVE_CONTENT =
  /<\s*(?:[\w-]+:)?(?:script|foreignObject|iframe|object|embed|animate|set)\b|[\s/"']on[a-z]+\s*=|javascript:|<!(?:DOCTYPE|ENTITY)|<\?xml-stylesheet|@import/i;
/** A link to anything but a part of the same file or an embedded picture. */
const OUTSIDE_LINK =
  /\b(?:href|src)\s*=\s*["']\s*(?!#|data:image\/(?:png|jpeg|gif|webp);)|url\(\s*["']?\s*(?!["']?#)/i;

/** The SVG's text, or null when it isn't one or could do more than be drawn. */
export const readSvg = (bytes: Uint8Array) => {
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
  if (
    !/^\s*(?:<\?xml[^>]*\?>\s*)?(?:<!--(?:(?!-->)[^])*-->\s*)*<svg[\s>]/i.test(
      text,
    )
  ) {
    return null;
  }
  return ACTIVE_CONTENT.test(text) || OUTSIDE_LINK.test(text) ? null : text;
};
