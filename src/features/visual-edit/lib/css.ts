import { cssLanguage } from "@codemirror/lang-css";
import type { SyntaxNode } from "@lezer/common";

import { dominantBreak } from "@/lib/line-endings";

import { inUnitOf, rewriteBox, splitValue, wholeBox } from "./box";
import type { TextEdit } from "./edits";
import { boxOf, type Side, type StyleProperty, type StyleValue } from "./types";

/** One declaration, by the position of its parts. */
export interface Declaration {
  name: string;
  from: number;
  to: number;
  /** The value without `!important`. */
  value: { from: number; to: number };
  important: boolean;
}

export interface CssRule {
  /** The selector as the browser writes it. */
  selector: string;
  from: number;
  block: { from: number; to: number };
  declarations: Declaration[];
}

/** Written like `CSSStyleRule.selectorText`, as far as spaces and quotes go. */
export const normalizeSelector = (selector: string) =>
  selector
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/\s+/g, " ")
    .replace(/\s*([>+~,])\s*(?![^[(]*[\])])/g, (_, mark: string) =>
      mark === "," ? ", " : ` ${mark} `,
    )
    .replace(/'/g, '"')
    .trim();

const declarationsIn = (block: SyntaxNode, text: string, offset: number) => {
  const found: Declaration[] = [];
  for (const node of block.getChildren("Declaration")) {
    const name = node.getChild("PropertyName") ?? node.getChild("VariableName");
    const colon = node.getChild(":");
    if (!name || !colon) continue;
    const important = node.getChild("Important");
    const raw = text.slice(colon.to, important?.from ?? node.to);
    const from = colon.to + raw.length - raw.trimStart().length;
    found.push({
      name: text.slice(name.from, name.to).toLowerCase(),
      from: node.from + offset,
      to: node.to + offset,
      value: { from: from + offset, to: from + raw.trim().length + offset },
      important: important !== null,
    });
  }
  return found;
};

/** Every top-level rule (or one in a `@layer`) in a stylesheet's text. */
export const readRules = (css: string, offset = 0): CssRule[] => {
  const rules: CssRule[] = [];
  cssLanguage.parser.parse(css).iterate({
    enter: ({ name, node }) => {
      if (name === "RuleSet") {
        const block = node.getChild("Block");
        if (block && css[block.to - 1] === "}") {
          rules.push({
            selector: normalizeSelector(css.slice(node.from, block.from)),
            from: node.from + offset,
            block: { from: block.from + offset, to: block.to + offset },
            declarations: declarationsIn(block, css, offset),
          });
        }
        return false;
      }
      if (name === "StyleSheet") return;
      if (name === "Block") return;
      // Conditional rules aren't the element's plain look.
      return (
        name === "AtRule" && /^@layer\b/.test(css.slice(node.from, node.to))
      );
    },
  });
  return rules;
};

/** The declarations of a `style="…"` attribute. */
export const readInline = (value: string, offset: number) => {
  const block = cssLanguage.parser
    .parse(`x{${value}}`)
    .topNode.getChild("RuleSet")
    ?.getChild("Block");
  return block ? declarationsIn(block, `x{${value}}`, offset - 2) : [];
};

const SHORTHANDS: Partial<Record<StyleProperty, string[]>> = {
  "background-color": ["background"],
  "border-color": ["border"],
  "font-size": ["font"],
  "font-weight": ["font"],
};

/** Names that can decide a property in a list of declarations. */
export const namesFor = (property: StyleProperty) => {
  const box = boxOf(property);
  return [property, ...(box ? [box.box] : (SHORTHANDS[property] ?? []))];
};

/** The one a browser would use: the last, unless an earlier one is important. */
const winning = (declarations: Declaration[], names: string[]) => {
  const all = declarations.filter(({ name }) => names.includes(name));
  return all.findLast(({ important }) => important) ?? all.at(-1) ?? null;
};

/** What to write in a list of declarations: values to replace, and new ones. */
export interface DeclarationChange {
  edits: TextEdit[];
  added: { name: string; value: string }[];
}

/**
 * Sets properties in one list of declarations. `padding` and `margin` keep
 * their shorthand when it can say the same thing.
 */
export const changeDeclarations = (
  text: string,
  declarations: Declaration[],
  styles: Partial<Record<StyleProperty, StyleValue>>,
  rootPx: number,
): DeclarationChange => {
  const change: DeclarationChange = { edits: [], added: [] };
  const valueOf = ({ value }: Declaration) => text.slice(value.from, value.to);
  const replace = ({ value }: Declaration, next: string) =>
    change.edits.push({ ...value, text: next });

  const boxes: Record<string, Partial<Record<Side, string>>> = {};
  for (const [name, value] of Object.entries(styles)) {
    const property = name as StyleProperty;
    const box = boxOf(property);
    if (box) {
      (boxes[box.box] ??= {})[box.side] = value.css;
      continue;
    }
    const own = winning(declarations, [
      property,
      ...(SHORTHANDS[property] ?? []),
    ]);
    const written = value.token?.startsWith("--")
      ? `var(${value.token})`
      : value.css;
    if (own?.name === property) {
      replace(own, inUnitOf(valueOf(own), written, rootPx));
    } else if (
      own?.name === "background" &&
      splitValue(valueOf(own)).length === 1 &&
      !/url\(|gradient|^var\(|^none$/.test(valueOf(own))
    ) {
      replace(own, written);
    } else change.added.push({ name: property, value: written });
  }

  for (const [box, sides] of Object.entries(boxes)) {
    const left: Partial<Record<Side, string>> = { ...sides };
    const shorthand = winning(declarations, [box]);
    for (const side of Object.keys(sides) as Side[]) {
      const own = winning(declarations, [`${box}-${side}`]);
      // One written before the shorthand is overruled by it.
      if (!own || (shorthand && shorthand.from > own.from)) continue;
      replace(own, inUnitOf(valueOf(own), sides[side]!, rootPx));
      delete left[side];
    }
    if (Object.keys(left).length === 0) continue;
    if (shorthand) {
      const like = splitValue(valueOf(shorthand))[0] ?? null;
      const inUnit = Object.fromEntries(
        Object.entries(left).map(([side, css]) => [
          side,
          inUnitOf(like, css, rootPx),
        ]),
      );
      const next = rewriteBox(valueOf(shorthand), inUnit);
      if (next) {
        replace(shorthand, next);
        continue;
      }
    }
    const whole = wholeBox(left);
    if (whole) change.added.push({ name: box, value: whole });
    else {
      for (const [side, css] of Object.entries(left)) {
        change.added.push({ name: `${box}-${side}`, value: css });
      }
    }
  }
  return change;
};

/** The edits that change one rule of a stylesheet. */
export const editRule = (
  text: string,
  rule: CssRule,
  styles: Partial<Record<StyleProperty, StyleValue>>,
  rootPx: number,
): TextEdit[] => {
  const { edits, added } = changeDeclarations(
    text,
    rule.declarations,
    styles,
    rootPx,
  );
  if (added.length === 0) return edits;
  const { block } = rule;
  const lineBreak = dominantBreak(text);
  const indentAt = (offset: number) =>
    /^[ \t]*/.exec(
      text.slice(text.lastIndexOf("\n", offset - 1) + 1, offset),
    )![0];
  const lines = added.map(({ name, value }) => `${name}: ${value};`);
  const last = rule.declarations.at(-1);
  const oneLine = !text.slice(block.from, block.to).includes("\n");
  if (!last) {
    const indent = indentAt(rule.from);
    return [
      ...edits,
      {
        from: block.from + 1,
        to: block.from + 1,
        text: oneLine
          ? `${lineBreak}${lines.map((line) => `${indent}  ${line}`).join(lineBreak)}${lineBreak}${indent}`
          : lines.map((line) => `${lineBreak}${indent}  ${line}`).join(""),
      },
    ];
  }
  const closed = /^\s*;/.exec(text.slice(last.to, block.to));
  const at = last.to + (closed?.[0].length ?? 0);
  const start = closed ? "" : ";";
  const between = oneLine ? " " : lineBreak + indentAt(last.from);
  return [
    ...edits,
    {
      from: at,
      to: at,
      text: start + lines.map((line) => between + line).join(""),
    },
  ];
};

/** The new value of a `style="…"` attribute's text. */
export const editInlineCss = (
  value: string,
  styles: Partial<Record<StyleProperty, StyleValue>>,
  rootPx: number,
) => {
  const { edits, added } = changeDeclarations(
    value,
    readInline(value, 0),
    styles,
    rootPx,
  );
  let next = value;
  for (const { from, to, text } of [...edits].sort((a, b) => b.from - a.from)) {
    next = next.slice(0, from) + text + next.slice(to);
  }
  if (added.length === 0) return next;
  const lines = added.map((item) => `${item.name}: ${item.value}`).join("; ");
  const head = next.trimEnd();
  if (!head) return lines;
  return `${head}${head.endsWith(";") ? "" : ";"} ${lines}`;
};

/** How strongly a selector counts: ids, classes, types. */
export const specificity = (selector: string) => {
  const plain = selector
    .replace(/:where\([^)]*\)/g, "")
    .replace(/"[^"]*"/g, "");
  const ids = plain.match(/#[\w-]+/g)?.length ?? 0;
  const classes =
    plain.match(/\.[\w\\-]+|\[[^\]]*\]|(?<!:):(?!not|is|has|:)[\w-]+/g)
      ?.length ?? 0;
  const types =
    plain.match(/(?:^|[\s>+~(])[a-z][\w-]*|::[\w-]+/gi)?.length ?? 0;
  return ids * 1_000_000 + classes * 1_000 + types;
};
