/** Text from a thread as a Markdown quote; code keeps its lines in a fence. */
export const toQuote = (text: string, { code = false } = {}) => {
  const lines = text
    .replace(/\r\n?/g, "\n")
    .replace(/^(?:[ \t]*\n)+/, "")
    .trimEnd()
    .split("\n");
  if (lines.length === 1 && !lines[0]) return "";
  // Longer than any run of backticks in the code, so it can't end early.
  const longest = Math.max(
    2,
    ...(text.match(/`+/g) ?? []).map((run) => run.length),
  );
  const fence = "`".repeat(longest + 1);
  return (code ? [fence, ...lines, fence] : lines)
    .map((line) => (line.trim() ? `> ${line}` : ">"))
    .join("\n");
};

export interface QuotePart {
  quote: boolean;
  /** The quote is one block of code. */
  code?: boolean;
  text: string;
}

const FENCE = /^\s*(`{3,}|~{3,})/;

/**
 * A prompt as its quotes and the words between them, so a quote can look like
 * one. The lines of a pasted code block are never taken for a quote.
 */
export const splitQuotes = (text: string): QuotePart[] => {
  if (!/^>/m.test(text)) return [{ quote: false, text }];
  const parts: { quote: boolean; lines: string[] }[] = [];
  let open: string | null = null;
  for (const line of text.split("\n")) {
    const quote = open === null && line.startsWith(">");
    if (!quote) {
      const fence = FENCE.exec(line)?.[1];
      if (open === null) open = fence ?? null;
      else if (fence?.startsWith(open)) open = null;
    }
    const shown = quote ? line.replace(/^> ?/, "") : line;
    const last = parts.at(-1);
    if (last?.quote === quote) last.lines.push(shown);
    else parts.push({ quote, lines: [shown] });
  }
  return parts.flatMap(({ quote, lines }) => {
    // A quote has a gap of its own; the blank lines around it aren't needed.
    const joined = lines.join("\n").replace(/^\n+|\n+$/g, "");
    if (!joined) return [];
    // A quoted code block says it is code by its look.
    const fenced = /^(`{3,})\n([\s\S]*)\n\1$/.exec(joined);
    return quote && fenced
      ? { quote, code: true, text: fenced[2] }
      : { quote, text: joined };
  });
};
