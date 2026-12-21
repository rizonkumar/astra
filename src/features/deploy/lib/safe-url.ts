/** The URL if it is an absolute http(s) URL, otherwise undefined. */
export const safeHttpUrl = (value: string | null | undefined) => {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:"
      ? url.href
      : undefined;
  } catch {
    return undefined;
  }
};
