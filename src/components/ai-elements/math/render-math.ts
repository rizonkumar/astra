/**
 * A formula as HTML and MathML, by KaTeX. The text is anyone's, so it may not
 * link, load, set HTML attributes or grow without end; KaTeX escapes the rest.
 */
import katex from "katex";

export const MAX_FORMULA_CHARS = 4_000;
const MAX_EXPANSIONS = 500;
/** In em, for what a formula sizes itself. */
const MAX_SIZE = 20;
const MAX_HTML_CHARS = 600_000;
const CACHED = 300;

/** KaTeX refuses these too, but would show their name in red. */
const REFUSED = /\\(?:href|url|includegraphics|html[A-Za-z]+)(?![A-Za-z])/;

const rendered = new Map<string, string | null>();

const render = (tex: string, display: boolean) => {
  if (tex.length > MAX_FORMULA_CHARS || REFUSED.test(tex)) return null;
  try {
    const html = katex.renderToString(tex, {
      displayMode: display,
      output: "htmlAndMathml",
      throwOnError: true,
      strict: "ignore",
      trust: false,
      maxSize: MAX_SIZE,
      maxExpand: MAX_EXPANSIONS,
    });
    return html.length > MAX_HTML_CHARS ? null : html;
  } catch {
    // Not a formula KaTeX knows, or one that is nested too deep.
    return null;
  }
};

/** The formula's markup, or null when its source has to do. */
export const renderMath = (tex: string, display: boolean) => {
  const key = `${display ? "b" : "i"}${tex}`;
  const known = rendered.get(key);
  if (known !== undefined) return known;
  const html = render(tex, display);
  rendered.set(key, html);
  if (rendered.size > CACHED) rendered.delete(rendered.keys().next().value!);
  return html;
};
