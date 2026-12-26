import type { SyntaxNode, Tree } from "@lezer/common";
import { parser } from "@lezer/javascript";

import {
  classTokens,
  JOINERS,
  type ClassRegion,
  type ClassToken,
} from "@/features/styles/lib/class-regions";
import { dominantBreak } from "@/lib/line-endings";

import { cutText } from "../../../../convex/lib/text";
import { inUnitOf, rewriteBox, wholeBox } from "./box";
import type { TextEdit } from "./edits";
import { readLiteral, readMarkup, type SourceChar } from "./text";
import {
  boxOf,
  CannotEdit,
  type Side,
  type StyleProperty,
  type StyleValue,
} from "./types";

const jsx = parser.configure({ dialect: "ts jsx" });

/** `.js` and `.jsx` too: the TypeScript dialect reads both. */
export const parseJsx = (text: string) => jsx.parse(text);

const MAX_SHOWN = 40;
const clip = (code: string) => {
  const line = code.replace(/\s+/g, " ").trim();
  return line.length > MAX_SHOWN ? `${cutText(line, 0, MAX_SHOWN)}…` : line;
};

const childrenOf = (node: SyntaxNode) => {
  const children: SyntaxNode[] = [];
  for (let child = node.firstChild; child; child = child.nextSibling) {
    children.push(child);
  }
  return children;
};

export interface JsxElement {
  node: SyntaxNode;
  /** `<div …>` or `<img … />`. */
  open: SyntaxNode;
  selfClosing: boolean;
  tag: string;
  nameEnd: number;
}

const readElement = (node: SyntaxNode, text: string): JsxElement | null => {
  const open =
    node.getChild("JSXOpenTag") ?? node.getChild("JSXSelfClosingTag");
  const name = open?.firstChild?.nextSibling;
  if (!open || !name || !/^JSX/.test(name.name)) return null;
  return {
    node,
    open,
    selfClosing: open.name === "JSXSelfClosingTag",
    tag: text.slice(name.from, name.to),
    nameEnd: name.to,
  };
};

const hasError = (node: SyntaxNode) => {
  let found = false;
  node.cursor().iterate((child) => {
    if (child.type.isError) found = true;
    return !found;
  });
  return found;
};

/** The element whose `<` is exactly at `offset`, if it is a `tag`. */
export const elementAt = (
  tree: Tree,
  text: string,
  offset: number,
  tag: string,
): JsxElement | null => {
  let node: SyntaxNode | null = tree.resolveInner(offset, 1);
  while (node && node.name !== "JSXElement") node = node.parent;
  if (!node || node.from !== offset) return null;
  const element = readElement(node, text);
  if (!element || element.tag.toLowerCase() !== tag.toLowerCase()) return null;
  return hasError(element.open) ? null : element;
};

/** The only `tag` that starts on a line; null when there are none or several. */
export const elementOnLine = (
  tree: Tree,
  text: string,
  line: number,
  tag: string,
) => {
  const found: number[] = [];
  tree.iterate({
    enter: ({ name, node }) => {
      if (name !== "JSXElement") return;
      const element = readElement(node, text);
      if (
        element?.tag === tag &&
        text.slice(0, node.from).split("\n").length === line
      ) {
        found.push(node.from);
      }
    },
  });
  return found.length === 1 ? found[0] : null;
};

/* ---------- Text ---------- */

export interface StaticText {
  chars: SourceChar[];
  insertAt: number;
}

/** The element's text, when the code has it word for word. */
export const jsxText = (element: JsxElement, text: string): StaticText => {
  if (element.selfClosing) {
    throw new CannotEdit("This element has no text of its own in the code.");
  }
  const chars: SourceChar[] = [];
  for (const child of childrenOf(element.node)) {
    if (child === element.open || child.name === "JSXCloseTag") continue;
    if (child.from < element.open.to) continue;
    if (child.name === "JSXText") {
      chars.push(...readMarkup(text, child.from, child.to, "jsx"));
      continue;
    }
    if (child.name === "JSXElement") {
      throw new CannotEdit(
        "This text has other elements inside it. Select the one with the words to change.",
      );
    }
    const [value, ...rest] = childrenOf(child).filter(
      ({ name }) => name !== "{" && name !== "}",
    );
    const literal =
      rest.length === 0 &&
      (value?.name === "String" ||
        (value?.name === "TemplateString" && !value.getChild("Interpolation")))
        ? readLiteral(text, value.from, value.to)
        : null;
    if (!literal) {
      throw new CannotEdit(
        value?.name === "BlockComment"
          ? "There is a comment inside this text."
          : `This text comes from the code: ${clip(text.slice(child.from, child.to))}`,
      );
    }
    chars.push(...literal);
  }
  return { chars, insertAt: element.open.to };
};

/* ---------- Attributes ---------- */

const attributesOf = (element: JsxElement) =>
  childrenOf(element.open).filter(({ name }) =>
    /^JSX(?:Spread)?Attribute$/.test(name),
  );

const attribute = (element: JsxElement, text: string, names: string[]) =>
  attributesOf(element).findLast((node) => {
    const name = node.name === "JSXAttribute" && node.firstChild;
    return name && names.includes(text.slice(name.from, name.to));
  }) ?? null;

/** `{...props}`, which can bring any attribute, after `node` or anywhere. */
const spreadAfter = (element: JsxElement, node: SyntaxNode | null) =>
  attributesOf(element).some(
    ({ name, from }) =>
      name === "JSXSpreadAttribute" && (!node || from > node.from),
  );

/** The expression in `name={…}`. */
const expressionOf = (node: SyntaxNode) => {
  const escape = node.getChild("JSXEscape");
  return escape
    ? (childrenOf(escape).find(
        ({ name }) => !["{", "}", "BlockComment", "LineComment"].includes(name),
      ) ?? null)
    : null;
};

export interface ClassList {
  /** Text whose class names always apply. */
  regions: ClassRegion[];
  tokens: ClassToken[];
  /** Part of the list is worked out when the page runs. */
  dynamic: string | null;
  /** `styles.card` from a CSS module, by the import's name. */
  modules: { object: string; name: string }[];
  /** Where a new attribute goes, when there is none. */
  insert: { at: number; name: string } | null;
}

const moduleClass = (node: SyntaxNode, text: string) => {
  if (node.name !== "MemberExpression") return null;
  const match = /^([\w$]+)(?:\.([\w$-]+)|\[\s*["']([\w-]+)["']\s*\])$/.exec(
    text.slice(node.from, node.to),
  );
  return match ? { object: match[1], name: match[2] ?? match[3] } : null;
};

export const jsxClasses = (element: JsxElement, text: string): ClassList => {
  const list: ClassList = {
    regions: [],
    tokens: [],
    dynamic: null,
    modules: [],
    insert: null,
  };
  const node = attribute(element, text, ["className", "class"]);
  if (!node) {
    if (spreadAfter(element, null)) {
      list.dynamic = "attributes passed in from outside";
    } else list.insert = { at: element.nameEnd, name: "className" };
    return list;
  }
  const add = (from: number, to: number, ends: Partial<ClassRegion> = {}) => {
    if (text.slice(from, to).includes("\\")) return;
    const region = { from, to, ...ends };
    list.regions.push(region);
    list.tokens.push(...classTokens(text, region));
  };
  /** A literal's own words, or false when it is worked out. */
  const literal = (value: SyntaxNode) => {
    if (value.name === "String" || value.name === "JSXAttributeValue") {
      add(value.from + 1, value.to - 1);
      return true;
    }
    if (value.name !== "TemplateString") return false;
    let from = value.from + 1;
    let openStart = false;
    for (const part of value.getChildren("Interpolation")) {
      add(from, part.from, { openStart, openEnd: true });
      from = part.to;
      openStart = true;
    }
    add(from, value.to - 1, { openStart });
    return !openStart;
  };
  const plain = node.getChild("JSXAttributeValue");
  const value = plain ?? expressionOf(node);
  if (!value) return { ...list, dynamic: "code" };
  if (literal(value)) {
    if (spreadAfter(element, node)) {
      list.dynamic = "attributes passed in from outside";
    }
    return list;
  }
  list.dynamic = clip(text.slice(value.from, value.to));
  const found = moduleClass(value, text);
  if (found) list.modules.push(found);
  const callee = value.name === "CallExpression" && value.firstChild;
  const args = value.getChild("ArgList");
  if (callee && args && JOINERS.has(text.slice(callee.from, callee.to))) {
    let computed = false;
    for (const argument of childrenOf(args)) {
      if (/^[(),]$/.test(argument.name)) continue;
      const inModule = moduleClass(argument, text);
      if (inModule) list.modules.push(inModule);
      if (!literal(argument)) computed = true;
    }
    if (!computed) list.dynamic = null;
  }
  return list;
};

/** A new attribute, on a line of its own when the others are. */
const newAttribute = (
  element: JsxElement,
  text: string,
  code: string,
  first: boolean,
): TextEdit => {
  const attributes = attributesOf(element);
  const at = first
    ? element.nameEnd
    : (attributes.at(-1)?.to ?? element.nameEnd);
  const [sibling] = attributes;
  const lead = sibling && text.slice(element.nameEnd, sibling.from);
  const space =
    lead && /^\s*\n[ \t]*$/.test(lead)
      ? dominantBreak(text) + /[ \t]*$/.exec(lead)![0]
      : " ";
  return { from: at, to: at, text: space + code };
};

export const addClassAttribute = (
  element: JsxElement,
  text: string,
  classes: string,
) => newAttribute(element, text, `className="${classes}"`, true);

/* ---------- Inline style ---------- */

const camel = (name: string) =>
  name.replace(/-(\w)/g, (_, letter: string) => letter.toUpperCase());

const quoteOf = (text: string) =>
  /\bfrom\s+(['"])/.exec(text)?.[1] ?? /['"]/.exec(text)?.[0] ?? '"';

const kebab = (name: string) =>
  name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);

interface StyleEntry {
  name: string;
  from: number;
  value: SyntaxNode | null;
}

const styleEntries = (object: SyntaxNode, text: string) =>
  object.getChildren("Property").flatMap<StyleEntry>((property) => {
    const [key, ...rest] = childrenOf(property);
    if (key.name === "Spread") return [];
    return [
      {
        name: text.slice(key.from, key.to).replace(/^["']|["']$/g, ""),
        from: property.from,
        value: rest.find(({ name }) => name !== ":") ?? null,
      },
    ];
  });

/** The properties its `style={{ … }}` sets, as CSS names them. */
export const jsxStyleNames = (element: JsxElement, text: string) => {
  const node = attribute(element, text, ["style"]);
  const object = node && expressionOf(node);
  return object?.name === "ObjectExpression"
    ? styleEntries(object, text).map(({ name }) => kebab(name))
    : [];
};

/** Sets properties in the element's `style={{ … }}`. */
export const editInlineStyle = (
  element: JsxElement,
  text: string,
  styles: Partial<Record<StyleProperty, StyleValue>>,
  rootPx: number,
): TextEdit[] => {
  const node = attribute(element, text, ["style"]);
  const quote = quoteOf(text);
  const literal = (css: string) => `${quote}${css}${quote}`;
  const written = ({ css, token }: StyleValue) =>
    token?.startsWith("--") ? `var(${token})` : css;

  const added: [string, string][] = [];
  const edits: TextEdit[] = [];
  let object: SyntaxNode | null = null;
  let entries: StyleEntry[] = [];
  if (node) {
    if (spreadAfter(element, node)) {
      throw new CannotEdit(
        "Attributes passed in from outside can replace this element's style.",
      );
    }
    object = expressionOf(node);
    if (object?.name !== "ObjectExpression") {
      throw new CannotEdit(
        `This element's style comes from the code: ${clip(text.slice(node.from, node.to))}`,
      );
    }
    entries = styleEntries(object, text);
  } else if (spreadAfter(element, null)) {
    throw new CannotEdit(
      "Attributes passed in from outside can bring this element's style.",
    );
  }

  const entry = (...names: string[]) =>
    entries.findLast(({ name }) => names.map(camel).includes(name));
  /** The entry's plain value, as CSS. */
  const read = ({ name, value }: StyleEntry) => {
    const code = value && text.slice(value.from, value.to);
    if (value?.name === "String" && !code!.includes("\\")) {
      return code!.slice(1, -1);
    }
    if (value?.name === "Number") {
      return name === "fontWeight" ? code! : `${code}px`;
    }
    throw new CannotEdit(
      `The ${name} in this element's style comes from the code: ${clip(code ?? name)}`,
    );
  };
  const replace = (found: StyleEntry, css: string) => {
    const old = read(found);
    const next = inUnitOf(old, css, rootPx);
    const { from, to, name } = found.value!;
    const px = /^(-?[\d.]+)(?:px)?$/.exec(next);
    edits.push({
      from,
      to,
      text: name === "Number" && px ? px[1] : literal(next),
    });
  };

  const boxes: Record<string, Partial<Record<Side, string>>> = {};
  for (const [name, value] of Object.entries(styles)) {
    const property = name as StyleProperty;
    const box = boxOf(property);
    if (box) {
      (boxes[box.box] ??= {})[box.side] = value.css;
      continue;
    }
    const own = entry(property);
    if (own) replace(own, written(value));
    else added.push([camel(property), written(value)]);
  }
  for (const [box, sides] of Object.entries(boxes)) {
    const left = { ...sides };
    for (const side of Object.keys(sides) as Side[]) {
      const own = entry(`${box}-${side}`);
      if (!own) continue;
      replace(own, sides[side]!);
      delete left[side];
    }
    if (Object.keys(left).length === 0) continue;
    const shorthand = entry(box);
    // React warns about mixing a shorthand with its sides.
    const next = shorthand && rewriteBox(read(shorthand), left);
    if (next) replace(shorthand, next);
    else {
      const whole = wholeBox(left);
      if (whole) added.push([box, whole]);
      else {
        for (const [side, css] of Object.entries(left)) {
          added.push([camel(`${box}-${side}`), css]);
        }
      }
    }
  }
  if (added.length === 0) return edits;

  const code = added.map(([name, css]) => `${name}: ${literal(css)}`);
  if (!object) {
    return [
      newAttribute(element, text, `style={{ ${code.join(", ")} }}`, false),
    ];
  }
  const last = object.getChildren("Property").at(-1);
  if (!last) {
    edits.push({
      from: object.from,
      to: object.to,
      text: `{ ${code.join(", ")} }`,
    });
    return edits;
  }
  const comma = /^\s*,/.exec(text.slice(last.to, object.to));
  const lead = text.slice(object.from + 1, last.from);
  const between = /\n/.test(lead)
    ? dominantBreak(text) +
      /[ \t]*$/.exec(text.slice(object.from, last.from))![0]
    : " ";
  const at = last.to + (comma?.[0].length ?? 0);
  edits.push({
    from: at,
    to: at,
    text:
      (comma ? "" : ",") +
      between +
      code.join(`,${between}`) +
      (comma ? "," : ""),
  });
  return edits;
};

/* ---------- Where the element is used ---------- */

const LIST_METHODS = /^(?:map|flatMap|from)$/;

/** Rendered once per item of some data. */
export const isInList = (element: JsxElement, text: string) => {
  for (let node = element.node.parent; node; node = node.parent) {
    if (!/^(?:ArrowFunction|FunctionExpression)$/.test(node.name)) continue;
    const call = node.parent?.name === "ArgList" ? node.parent.parent : null;
    const callee = call?.firstChild;
    const method = callee?.getChild("PropertyName");
    if (method && LIST_METHODS.test(text.slice(method.from, method.to))) {
      return true;
    }
  }
  return false;
};

export interface Component {
  name: string | null;
  isDefault: boolean;
  /** Names other files can import it by. */
  exportedAs: string[];
}

/** The component whose code the element is in. */
export const componentOf = (
  tree: Tree,
  element: JsxElement,
  text: string,
): Component | null => {
  const slice = (node: SyntaxNode) => text.slice(node.from, node.to);
  let name: string | null = null;
  let declared: SyntaxNode | null = null;
  for (let node = element.node.parent; node; node = node.parent) {
    if (
      !/^(?:FunctionDeclaration|ClassDeclaration|VariableDeclaration|ExportDeclaration)$/.test(
        node.name,
      )
    ) {
      continue;
    }
    const definition = node.getChild("VariableDefinition");
    const found = definition && slice(definition);
    if (found && /^[A-Z]/.test(found)) {
      name = found;
      declared = node;
      break;
    }
    if (node.name === "ExportDeclaration" && node.getChild("default")) {
      declared = node;
      break;
    }
  }
  if (!declared) return null;
  const exported =
    declared.name === "ExportDeclaration"
      ? declared
      : declared.parent?.name === "ExportDeclaration"
        ? declared.parent
        : null;
  let isDefault = Boolean(exported?.getChild("default"));
  const exportedAs = exported && !isDefault && name ? [name] : [];
  if (name) {
    for (const node of tree.topNode.getChildren("ExportDeclaration")) {
      const group = node.getChild("ExportGroup");
      if (group && !node.getChild("String")) {
        for (const item of slice(group).replace(/[{}]/g, "").split(",")) {
          const [own, , as = own] = item.trim().split(/\s+/);
          if (own !== name) continue;
          if (as === "default") isDefault = true;
          else exportedAs.push(as);
        }
      } else if (
        node.getChild("default") &&
        new RegExp(`\\b${name.replace(/\$/g, "\\$")}\\b`).test(
          slice(node).slice(0, 200),
        )
      ) {
        isDefault = true;
      }
    }
  }
  return { name, isDefault, exportedAs };
};
