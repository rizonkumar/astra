import type { SyntaxNode, Tree } from "@lezer/common";
import { parser } from "@lezer/html";

import { classTokens } from "@/features/styles/lib/class-regions";

import { editInlineCss, readInline } from "./css";
import type { TextEdit } from "./edits";
import type { ClassList, StaticText } from "./jsx";
import { readMarkup } from "./text";
import { CannotEdit, type StyleProperty, type StyleValue } from "./types";

export const parseHtml = (text: string) => parser.parse(text);

export interface HtmlElement {
  node: SyntaxNode;
  open: SyntaxNode;
  tag: string;
  nameEnd: number;
}

const readElement = (node: SyntaxNode, text: string): HtmlElement | null => {
  const open = node.getChild("OpenTag") ?? node.getChild("SelfClosingTag");
  const name = open?.getChild("TagName");
  if (!open || !name) return null;
  return {
    node,
    open,
    tag: text.slice(name.from, name.to).toLowerCase(),
    nameEnd: name.to,
  };
};

/** One step from the page's root: the nth child of that tag. */
export interface TrailStep {
  tag: string;
  nth: number;
}

/** Tags a browser adds when the file leaves them out. */
const IMPLIED = new Set(["html", "head", "body", "tbody"]);

/** Follows the page's own tree through the file. */
export const elementByTrail = (
  tree: Tree,
  text: string,
  trail: TrailStep[],
): HtmlElement | null => {
  let node: SyntaxNode = tree.topNode;
  let element: HtmlElement | null = null;
  for (const { tag, nth } of trail) {
    const next = node
      .getChildren("Element")
      .flatMap((child) => readElement(child, text) ?? [])
      .filter((child) => child.tag === tag)[nth];
    if (next) {
      node = next.node;
      element = next;
    } else if (IMPLIED.has(tag) && nth === 0) element = null;
    else return null;
  }
  return element;
};

export const htmlElementAt = (
  tree: Tree,
  text: string,
  offset: number,
  tag: string,
) => {
  let node: SyntaxNode | null = tree.resolveInner(offset, 1);
  while (node && node.name !== "Element") node = node.parent;
  if (node?.from !== offset) return null;
  const element = readElement(node, text);
  return element?.tag === tag ? element : null;
};

const attribute = (element: HtmlElement, text: string, wanted: string) => {
  // The first one counts in HTML.
  for (const node of element.open.getChildren("Attribute")) {
    const name = node.getChild("AttributeName");
    if (!name || text.slice(name.from, name.to).toLowerCase() !== wanted) {
      continue;
    }
    const quoted = node.getChild("AttributeValue");
    const value = quoted ?? node.getChild("UnquotedAttributeValue");
    return {
      node,
      quoted: quoted !== null,
      from: value ? value.from + (quoted ? 1 : 0) : node.to,
      to: value ? value.to - (quoted ? 1 : 0) : node.to,
      empty: !value,
    };
  }
  return null;
};

export const attributeValue = (
  element: HtmlElement,
  text: string,
  name: string,
) => {
  const found = attribute(element, text, name);
  return found && !found.empty ? text.slice(found.from, found.to) : null;
};

export const htmlText = (element: HtmlElement, text: string): StaticText => {
  if (/^(?:pre|textarea|script|style|title)$/.test(element.tag)) {
    throw new CannotEdit("This element keeps its line breaks. Edit the file.");
  }
  if (element.open.name === "SelfClosingTag") {
    throw new CannotEdit("This element has no text of its own.");
  }
  let to = element.open.to;
  for (let child = element.node.firstChild; child; child = child.nextSibling) {
    if (child.name === "OpenTag" || child.name === "CloseTag") continue;
    if (child.name === "MissingCloseTag") continue;
    if (child.name === "Comment") {
      throw new CannotEdit("There is a comment inside this text.");
    }
    if (child.name === "Element") {
      throw new CannotEdit(
        "This text has other elements inside it. Select the one with the words to change.",
      );
    }
    to = child.to;
  }
  return {
    chars: readMarkup(text, element.open.to, to, "html"),
    insertAt: element.open.to,
  };
};

export const htmlClasses = (element: HtmlElement, text: string): ClassList => {
  const found = attribute(element, text, "class");
  const list: ClassList = {
    regions: [],
    tokens: [],
    dynamic: null,
    modules: [],
    insert: null,
  };
  if (!found) {
    list.insert = { at: element.nameEnd, name: "class" };
  } else if (found.empty || !found.quoted) {
    list.dynamic = "a class without quotes";
  } else {
    const region = { from: found.from, to: found.to };
    list.regions.push(region);
    list.tokens.push(...classTokens(text, region));
  }
  return list;
};

/** The properties its `style="…"` sets, as CSS names them. */
export const htmlStyleNames = (element: HtmlElement, text: string) =>
  readInline(attributeValue(element, text, "style") ?? "", 0).map(
    ({ name }) => name,
  );

export const editHtmlStyle = (
  element: HtmlElement,
  text: string,
  styles: Partial<Record<StyleProperty, StyleValue>>,
  rootPx: number,
): TextEdit[] => {
  const found = attribute(element, text, "style");
  if (!found) {
    const last = element.open.getChildren("Attribute").at(-1);
    const at = last?.to ?? element.nameEnd;
    const css = editInlineCss("", styles, rootPx);
    return [{ from: at, to: at, text: ` style="${css}"` }];
  }
  if (found.empty || !found.quoted) {
    throw new CannotEdit("This element's style has no quotes. Edit the file.");
  }
  const { from, to } = found;
  const value = text.slice(from, to);
  return [{ from, to, text: editInlineCss(value, styles, rootPx) }];
};
