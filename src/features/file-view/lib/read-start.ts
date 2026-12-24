/** Enough for the rows a table shows without holding a whole export. */
const MAX_BYTES = 4_000_000;

export interface FileStart {
  text: string;
  /** There is more in the file. */
  isCut: boolean;
}

/** Reads a file's first part, up to its last whole line, and stops there. */
export const readStart = async (
  url: string,
  signal: AbortSignal,
  maxBytes = MAX_BYTES,
): Promise<FileStart> => {
  const response = await fetch(url, { signal });
  if (!response.ok || !response.body)
    throw new Error("Couldn't read the file. Try again.");
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let text = "";
  let left = maxBytes;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return { text: text + decoder.decode(), isCut: false };
    text += decoder.decode(value.subarray(0, left), { stream: true });
    if (value.length > left) {
      void reader.cancel().catch(() => undefined);
      const end = text.lastIndexOf("\n");
      return { text: end > 0 ? text.slice(0, end) : text, isCut: true };
    }
    left -= value.length;
  }
};
