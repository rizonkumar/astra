/**
 * `text.slice(from, to)`, without half an emoji where it was cut: Convex
 * refuses to store or return one, and model providers refuse to read it.
 */
export const cutText = (text: string, from: number, to?: number) =>
  text.slice(from, to).replace(/^[\uDC00-\uDFFF]|[\uD800-\uDBFF]$/g, "");
