/**
 * A Figma frame as a short text a model can build from: layout, sizes,
 * colours, type and text, one layer per line. Pure, and careful with its
 * input: names and texts are written by whoever drew the file.
 */

import { cutText } from "../../../../convex/lib/text";

interface Color {
  r: number;
  g: number;
  b: number;
  a?: number;
}

interface Paint {
  type: string;
  visible?: boolean;
  opacity?: number;
  color?: Color;
  gradientStops?: { position: number; color: Color }[];
  imageRef?: string;
  scaleMode?: string;
}

interface Effect {
  type: string;
  visible?: boolean;
  radius?: number;
  color?: Color;
  offset?: { x: number; y: number };
  spread?: number;
}

interface TextStyle {
  fontFamily?: string;
  fontWeight?: number;
  fontSize?: number;
  italic?: boolean;
  lineHeightPx?: number;
  lineHeightUnit?: string;
  letterSpacing?: number;
  textAlignHorizontal?: string;
  textCase?: string;
  textDecoration?: string;
}

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface FigmaNode {
  id: string;
  name?: string;
  type: string;
  visible?: boolean;
  opacity?: number;
  children?: FigmaNode[];
  absoluteBoundingBox?: Box | null;
  layoutMode?: string;
  layoutWrap?: string;
  layoutPositioning?: string;
  layoutSizingHorizontal?: string;
  layoutSizingVertical?: string;
  itemSpacing?: number;
  counterAxisSpacing?: number;
  primaryAxisAlignItems?: string;
  counterAxisAlignItems?: string;
  paddingTop?: number;
  paddingRight?: number;
  paddingBottom?: number;
  paddingLeft?: number;
  cornerRadius?: number;
  rectangleCornerRadii?: number[];
  clipsContent?: boolean;
  fills?: Paint[];
  strokes?: Paint[];
  strokeWeight?: number;
  effects?: Effect[];
  characters?: string;
  style?: TextStyle;
  componentId?: string;
}

/** One frame as Figma's API answers it. */
export interface FigmaDocument {
  document: FigmaNode;
  components?: Record<string, { name?: string; componentSetId?: string }>;
  componentSets?: Record<string, { name?: string }>;
}

/** Fits a model's read of one attached text (30,000 characters). */
export const MAX_OUTLINE_CHARS = 24_000;
const MAX_TEXT_CHARS = 300;
const MAX_NAME_CHARS = 60;
/** Layers inside layers; deeper ones are counted, not shown. */
const MAX_DEPTH = 40;
/** A drawing up to this size is offered as an icon or logo to save. */
const MAX_DRAWING_EDGE = 400;

const SHAPES = new Set([
  "VECTOR",
  "BOOLEAN_OPERATION",
  "STAR",
  "LINE",
  "ELLIPSE",
  "REGULAR_POLYGON",
  "RECTANGLE",
]);
/** At least one of these makes a group of shapes a drawing, not boxes. */
const DRAWN = new Set([
  "VECTOR",
  "BOOLEAN_OPERATION",
  "STAR",
  "REGULAR_POLYGON",
]);

const num = (value: number) => String(Math.round(value * 100) / 100);

/** Quoted on one line, so a name can't start a line of its own. */
const quote = (text: string, max: number) => {
  const flat = text.replace(/\s+/g, " ").trim();
  return JSON.stringify(flat.length > max ? `${cutText(flat, 0, max)}…` : flat);
};

const hex = (value: number) =>
  Math.round(Math.min(1, Math.max(0, value)) * 255)
    .toString(16)
    .padStart(2, "0");

const colorOf = ({ r, g, b, a = 1 }: Color, opacity = 1) => {
  const alpha = Math.min(1, Math.max(0, a * opacity));
  const base = `#${hex(r)}${hex(g)}${hex(b)}`;
  return alpha < 1 ? `${base} at ${Math.round(alpha * 100)}%` : base;
};

const isShown = (item: { visible?: boolean; opacity?: number }) =>
  item.visible !== false && item.opacity !== 0;

const paintOf = (paint: Paint) => {
  if (paint.type === "SOLID" && paint.color) {
    return colorOf(paint.color, paint.opacity);
  }
  if (paint.type.startsWith("GRADIENT") && paint.gradientStops) {
    const kind = paint.type.replace("GRADIENT_", "").toLowerCase();
    const stops = paint.gradientStops
      .slice(0, 6)
      .map(
        (s) => `${colorOf(s.color, paint.opacity)} ${num(s.position * 100)}%`,
      );
    return `${kind} gradient (${stops.join(", ")})`;
  }
  if (paint.type === "IMAGE" && paint.imageRef) {
    return `image fill:${paint.imageRef}`;
  }
  return null;
};

const paintsOf = (paints: Paint[] = []) =>
  paints.filter(isShown).flatMap((paint) => paintOf(paint) ?? []);

const ALIGN: Record<string, string> = {
  CENTER: "center",
  MAX: "end",
  SPACE_BETWEEN: "space-between",
  BASELINE: "baseline",
};

const layoutOf = (node: FigmaNode) => {
  if (!node.layoutMode || node.layoutMode === "NONE") return [];
  const direction =
    { HORIZONTAL: "row", VERTICAL: "column" }[node.layoutMode] ??
    node.layoutMode.toLowerCase();
  const padding = [
    node.paddingTop,
    node.paddingRight,
    node.paddingBottom,
    node.paddingLeft,
  ].map((side) => num(side ?? 0));
  const main = ALIGN[node.primaryAxisAlignItems ?? ""];
  const cross = ALIGN[node.counterAxisAlignItems ?? ""];
  return [
    node.layoutWrap === "WRAP" ? `${direction} wrap` : direction,
    node.itemSpacing && `gap ${num(node.itemSpacing)}`,
    node.counterAxisSpacing && `line-gap ${num(node.counterAxisSpacing)}`,
    padding.some((side) => side !== "0") &&
      `padding ${new Set(padding).size === 1 ? padding[0] : padding.join(" ")}`,
    main && `justify ${main}`,
    cross && `align ${cross}`,
  ];
};

const typeOf = (style: TextStyle = {}) => [
  [
    style.fontFamily && quote(style.fontFamily, MAX_NAME_CHARS),
    style.fontWeight && num(style.fontWeight),
    style.fontSize && `${num(style.fontSize)}px`,
  ]
    .filter(Boolean)
    .join(" "),
  style.lineHeightPx &&
    style.lineHeightUnit !== "INTRINSIC_%" &&
    `line-height ${num(style.lineHeightPx)}px`,
  style.letterSpacing && `letter-spacing ${num(style.letterSpacing)}px`,
  style.italic && "italic",
  style.textAlignHorizontal &&
    style.textAlignHorizontal !== "LEFT" &&
    `text ${style.textAlignHorizontal.toLowerCase()}`,
  style.textCase &&
    style.textCase !== "ORIGINAL" &&
    `case ${style.textCase.toLowerCase()}`,
  style.textDecoration &&
    style.textDecoration !== "NONE" &&
    style.textDecoration.toLowerCase(),
];

const effectOf = (effect: Effect) => {
  if (effect.type.endsWith("SHADOW") && effect.color) {
    const { x = 0, y = 0 } = effect.offset ?? {};
    return `${effect.type === "INNER_SHADOW" ? "inner " : ""}shadow ${num(x)} ${num(y)} ${num(effect.radius ?? 0)} ${num(effect.spread ?? 0)} ${colorOf(effect.color)}`;
  }
  return effect.type.endsWith("BLUR")
    ? `${effect.type === "BACKGROUND_BLUR" ? "backdrop " : ""}blur ${num(effect.radius ?? 0)}`
    : null;
};

const radiusOf = ({
  rectangleCornerRadii: corners,
  cornerRadius,
}: FigmaNode) => {
  if (corners?.some((r) => r !== corners[0])) {
    return `radius ${corners.map(num).join(" ")}`;
  }
  const radius = cornerRadius ?? corners?.[0];
  return radius ? `radius ${num(radius)}` : null;
};

const hasPicture = (node: FigmaNode) =>
  (node.fills ?? []).some((fill) => fill.type === "IMAGE" && isShown(fill));

const kidsOf = (node: FigmaNode) => (node.children ?? []).filter(isShown);

/** Whether a layer is only shapes, at least one of them drawn: an icon or logo. */
const isDrawing = (node: FigmaNode) => {
  const box = node.absoluteBoundingBox;
  if (box && Math.max(box.width, box.height) > MAX_DRAWING_EDGE) return false;
  let drawn = false;
  const stack = [node];
  while (stack.length > 0) {
    const next = stack.pop()!;
    if (hasPicture(next)) return false;
    const kids = kidsOf(next);
    if (kids.length === 0 && !SHAPES.has(next.type)) return false;
    if (DRAWN.has(next.type)) drawn = true;
    if (next.type !== "BOOLEAN_OPERATION") stack.push(...kids);
  }
  return drawn;
};

/** Whether the frame shows a picture: such a render is smaller as a JPEG. */
export const usesPictures = (root: FigmaNode) => {
  const stack = [root];
  while (stack.length > 0) {
    const node = stack.pop()!;
    if (!isShown(node)) continue;
    if (hasPicture(node)) return true;
    stack.push(...(node.children ?? []));
  }
  return false;
};

const KIND: Record<string, string> = {
  TEXT: "text",
  INSTANCE: "component",
  COMPONENT: "component",
  COMPONENT_SET: "component set",
  RECTANGLE: "box",
  ELLIPSE: "ellipse",
  LINE: "line",
  GROUP: "group",
  SECTION: "section",
};

const componentName = (node: FigmaNode, source: FigmaDocument) => {
  const component = node.componentId
    ? source.components?.[node.componentId]
    : undefined;
  if (!component) return null;
  const set = component.componentSetId
    ? source.componentSets?.[component.componentSetId]?.name
    : undefined;
  return [set, component.name].filter(Boolean).join(": ") || null;
};

const SIZING: Record<string, string> = { FILL: "fill", HUG: "hug" };

const sizeOf = (node: FigmaNode) => {
  const box = node.absoluteBoundingBox;
  if (!box) return null;
  const side = (length: number, sizing?: string) =>
    `${num(length)}${SIZING[sizing ?? ""] ? `(${SIZING[sizing!]})` : ""}`;
  return `${side(box.width, node.layoutSizingHorizontal)}x${side(box.height, node.layoutSizingVertical)}`;
};

/** Where a layer sits, when its parent doesn't lay it out. */
const placeOf = (node: FigmaNode, parent: FigmaNode | null) => {
  const from = parent?.absoluteBoundingBox;
  const box = node.absoluteBoundingBox;
  const flows =
    parent?.layoutMode &&
    parent.layoutMode !== "NONE" &&
    node.layoutPositioning !== "ABSOLUTE";
  if (!from || !box || flows) return null;
  return `at ${num(box.x - from.x)},${num(box.y - from.y)}`;
};

interface Line {
  depth: number;
  text: string;
  /** Layers inside that a cut at this depth leaves out. */
  inside: number;
}

const describe = (
  node: FigmaNode,
  parent: FigmaNode | null,
  source: FigmaDocument,
  drawing: boolean,
) => {
  const fills = paintsOf(node.fills);
  const strokes = paintsOf(node.strokes);
  const component = componentName(node, source);
  const facts = [
    sizeOf(node),
    placeOf(node, parent),
    component && `uses ${quote(component, 2 * MAX_NAME_CHARS)}`,
    ...(drawing
      ? [`image node:${node.id}`]
      : [
          ...layoutOf(node),
          ...(node.type === "TEXT" ? typeOf(node.style) : []),
          fills.length > 0 &&
            `${node.type === "TEXT" ? "color" : "fill"} ${fills.join(" + ")}`,
          strokes.length > 0 &&
            `border ${num(node.strokeWeight ?? 1)} ${strokes.join(" + ")}`,
          radiusOf(node),
          ...(node.effects ?? []).filter(isShown).map(effectOf),
          node.clipsContent && kidsOf(node).length > 0 && parent && "clips",
        ]),
    node.opacity !== undefined &&
      node.opacity < 1 &&
      `opacity ${num(node.opacity)}`,
  ].filter(Boolean);
  const label =
    node.type === "TEXT"
      ? quote(node.characters ?? "", MAX_TEXT_CHARS)
      : quote(node.name ?? "", MAX_NAME_CHARS);
  const kind = drawing ? "drawing" : (KIND[node.type] ?? "frame");
  return `${kind} ${label}: ${facts.join(", ")}`;
};

const toLines = (source: FigmaDocument) => {
  const lines: Line[] = [];
  /** Returns how many layers the node is, itself included. */
  const walk = (node: FigmaNode, parent: FigmaNode | null, depth: number) => {
    const drawing = parent !== null && isDrawing(node);
    const line: Line = {
      depth,
      text: describe(node, parent, source, drawing),
      inside: 0,
    };
    if (depth < MAX_DEPTH) lines.push(line);
    if (!drawing && depth < MAX_DEPTH) {
      for (const child of kidsOf(node)) {
        line.inside += walk(child, node, depth + 1);
      }
    }
    return line.inside + 1;
  };
  walk(source.document, null, 0);
  return lines;
};

const render = (lines: Line[], deepest: number) =>
  lines
    .filter((line) => line.depth <= deepest)
    .map(
      ({ depth, text, inside }) =>
        `${"  ".repeat(depth)}- ${text}${depth === deepest && inside > 0 ? ` (+${inside} layers inside, not listed)` : ""}`,
    );

/**
 * The outline of a frame. When all of it doesn't fit, the deepest layers go
 * first, so the whole screen stays in view; past that the end is cut.
 */
export const buildOutline = (
  source: FigmaDocument,
  { fileKey, fileName }: { fileKey: string; fileName: string },
  maxChars = MAX_OUTLINE_CHARS,
) => {
  const lines = toLines(source);
  const head = [
    `Figma file ${quote(fileName, MAX_NAME_CHARS)} (file ${fileKey}).`,
    "One layer per line, indented by nesting. Sizes are in px, width x height; (fill) stretches and (hug) fits its content.",
    '"image node:…" and "fill:…" are ids of images that can be saved.',
    "",
  ].join("\n");
  const room = maxChars - head.length;
  let deepest = lines.reduce((max, { depth }) => Math.max(max, depth), 0);
  let shown = render(lines, deepest);
  const length = () => shown.reduce((sum, line) => sum + line.length + 1, 0);
  while (deepest > 1 && length() > room) {
    deepest -= 1;
    shown = render(lines, deepest);
  }
  if (length() > room) {
    const kept: string[] = [];
    let used = 60;
    for (const line of shown) {
      if (used + line.length + 1 > room) break;
      kept.push(line);
      used += line.length + 1;
    }
    kept.push(`(${shown.length - kept.length} more layers, not listed)`);
    shown = kept;
  }
  return head + shown.join("\n");
};
