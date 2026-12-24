/**
 * Draws a Mermaid diagram and hands it back as an image. Mermaid loads the
 * first time one is asked for.
 *
 * It is drawn off screen in its strictest mode with plain SVG text, and the
 * page only ever shows the result in an <img>: a browser runs no script,
 * follows no link and loads nothing from inside one.
 */
import { getTheme } from "@/lib/themes";
import { highContrast } from "@/lib/themes/high-contrast";

import { refusal, type Refusal } from "./check";
import { DIAGRAM_FONT, diagramColors } from "./colors";
import { bringsColors, plainStyles } from "./plain-styles";

export interface Drawing {
  src: string;
  width: number;
  height: number;
  /** It has colours of its own: shown in greys. */
  gray: boolean;
}

export type DrawResult =
  | { drawing: Drawing; problem?: undefined }
  | { drawing?: undefined; problem: Refusal | "broken" | "slow" };

const TIMEOUT_MS = 5_000;
const MAX_EDGES = 400;
/** Larger than any diagram that can still be read. */
const MAX_SVG_CHARS = 2_000_000;
const MAX_SIDE = 20_000;
const CACHED = 60;

/** What a diagram's own settings may not change: looks, labels and safety. */
const SECURE = [
  "secure",
  "securityLevel",
  "startOnLoad",
  "maxTextSize",
  "maxEdges",
  "suppressErrorRendering",
  "dompurifyConfig",
  "htmlLabels",
  "theme",
  "themeCSS",
  "themeVariables",
  "darkMode",
  "fontFamily",
  "altFontFamily",
  "fontSize",
  "arrowMarkerAbsolute",
  "deterministicIds",
  "logLevel",
];

const results = new Map<string, DrawResult>();
const keyOf = (code: string, colorKey: string) => `${colorKey}\n${code}`;

/** A result from before, so a block that shows again doesn't flash. */
export const drawnBefore = (code: string, colorKey: string) =>
  results.get(keyOf(code, colorKey)) ?? null;

const remember = (key: string, result: DrawResult) => {
  results.delete(key);
  results.set(key, result);
  if (results.size > CACHED) {
    results.delete(results.keys().next().value!);
  }
  return result;
};

/** "0 0 640 480" → the size of the picture. */
const sizeOf = (svg: SVGSVGElement) => {
  const [, , width, height] = (svg.getAttribute("viewBox") ?? "")
    .split(/[\s,]+/)
    .map(Number);
  return width > 0 && height > 0 && width <= MAX_SIDE && height <= MAX_SIDE
    ? { width: Math.ceil(width), height: Math.ceil(height) }
    : null;
};

/** Mermaid's markup as an image of a fixed size, or null when it can't be. */
const toDrawing = (markup: string): Omit<Drawing, "gray"> | null => {
  if (markup.length > MAX_SVG_CHARS) return null;
  // A document of its own: nothing in it loads or runs. Written back as XML,
  // which an image has to be.
  const svg = new DOMParser()
    .parseFromString(markup, "text/html")
    .querySelector("svg");
  const size = svg && sizeOf(svg);
  if (!svg || !size) return null;
  // Links do nothing inside an image; they needn't be in it either.
  svg.querySelectorAll("a").forEach((link) => {
    for (const name of ["href", "xlink:href", "target"]) {
      link.removeAttribute(name);
    }
  });
  svg.setAttribute("width", String(size.width));
  svg.setAttribute("height", String(size.height));
  svg.style.removeProperty("max-width");
  svg.style.removeProperty("background-color");
  const xml = new XMLSerializer().serializeToString(svg);
  return {
    src: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(xml)}`,
    ...size,
  };
};

const timeout = () =>
  new Promise<"slow">((resolve) =>
    window.setTimeout(() => resolve("slow"), TIMEOUT_MS),
  );

let count = 0;

const draw = async (code: string, colorKey: string): Promise<DrawResult> => {
  const { default: mermaid } = await import("mermaid");
  const [themeId, contrast] = colorKey.split(" ");
  const theme = getTheme(themeId);
  const ui = contrast === "high" ? highContrast(theme).ui : theme.ui;
  const colors = diagramColors(ui, theme.kind === "dark");
  const text = plainStyles(code, {
    fill: colors.activeTaskBkgColor,
    text: colors.textColor,
    line: colors.lineColor,
    band: colors.rectBkgColor,
  });

  // Off screen but laid out, since Mermaid measures its text. The interface
  // size (Settings) would scale those measurements, so it is taken out.
  const stage = document.createElement("div");
  stage.setAttribute("aria-hidden", "true");
  stage.inert = true;
  stage.style.cssText =
    "position:fixed;left:-10000px;top:0;width:1200px;visibility:hidden;pointer-events:none;contain:layout style;zoom:calc(1/var(--ui-zoom,1));font-size:14px;line-height:1.5;letter-spacing:normal";
  document.body.append(stage);
  try {
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: "strict",
      secure: SECURE,
      suppressErrorRendering: true,
      maxTextSize: MAX_SVG_CHARS,
      maxEdges: MAX_EDGES,
      logLevel: "fatal",
      htmlLabels: false,
      flowchart: { htmlLabels: false },
      class: { htmlLabels: false },
      // Wider than its text, a state would have it at the left edge.
      state: { minNodeWidth: 0 },
      theme: "base",
      themeVariables: colors,
      // Half see-through by default: the line would run through its label.
      themeCSS: ".edgeLabel rect, .edgeLabel .label rect { opacity: 1; }",
      // These two draw labels as HTML otherwise, in colours of their own.
      journey: {
        textPlacement: "tspan",
        actorColours: colors.steps,
        sectionFills: colors.steps,
        sectionColours: [colors.textColor],
      },
      timeline: { textPlacement: "tspan" },
      fontFamily: DIAGRAM_FONT,
    });
    count += 1;
    const rendering = mermaid.render(`flint-diagram-${count}`, text, stage);
    // It may still fail after its time is up; nobody waits for it then.
    rendering.catch(() => undefined);
    const drawn = await Promise.race([rendering, timeout()]);
    if (drawn === "slow") return { problem: "slow" };
    const drawing = toDrawing(drawn.svg);
    return drawing
      ? { drawing: { ...drawing, gray: bringsColors(code) } }
      : { problem: "size" };
  } catch {
    return { problem: "broken" };
  } finally {
    stage.remove();
    document
      .querySelectorAll(
        // What Mermaid adds next to it, or leaves when a drawing fails.
        "body > .mermaidTooltip, body > .__________cytoscape_container",
      )
      .forEach((node) => node.remove());
  }
};

/** One at a time: Mermaid's settings are shared by everything it draws. */
let queue: Promise<unknown> = Promise.resolve();

/** Never rejects; a diagram that can't be drawn says why. */
export const drawDiagram = (
  code: string,
  colorKey: string,
): Promise<DrawResult> => {
  const key = keyOf(code, colorKey);
  const refused = refusal(code);
  if (refused) return Promise.resolve(remember(key, { problem: refused }));
  const next = queue.then(async (): Promise<DrawResult> => {
    const known = results.get(key);
    if (known) return known;
    try {
      const result = await draw(code, colorKey);
      // Too slow once may be fast enough the next time.
      return result.problem === "slow" ? result : remember(key, result);
    } catch {
      // Mermaid itself didn't load; the next diagram tries again.
      return { problem: "broken" };
    }
  });
  queue = next;
  return next;
};
