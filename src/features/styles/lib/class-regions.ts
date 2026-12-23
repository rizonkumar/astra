import type { SyntaxNode } from "@lezer/common";
import { parser as htmlParser } from "@lezer/html";
import { parser as jsParser } from "@lezer/javascript";

import type { StyleRange } from "./protocol";
import { isCssFile, isHtmlFile } from "./style-files";

/** A stretch of text that lists class names. */
export interface ClassRegion extends StyleRange {
  /** An interpolation touches this end, so the word there may be cut. */
  openStart?: boolean;
  openEnd?: boolean;
}

export interface ClassToken extends StyleRange {
  name: string;
}

const CLASS_ATTRIBUTE = /^(?:class|className|\w+ClassName)$/;
/** Helpers whose object keys are classes: `cn({ "p-2": open })`. */
export const JOINERS = new Set([
  "cn",
  "cx",
  "clsx",
  "classNames",
  "classnames",
  "twMerge",
  "twJoin",
]);
/** Helpers whose object keys name variants. */
const VARIANT_HELPERS = new Set(["cva", "tv"]);

const jsx = jsParser.configure({ dialect: "ts jsx" });
const typescript = jsParser.configure({ dialect: "ts" });

const jsRegions = (path: string, text: string) => {
  const regions: ClassRegion[] = [];
  const slice = ({ from, to }: SyntaxNode) => text.slice(from, to);

  const collect = (node: SyntaxNode, keysAreClasses: boolean) => {
    switch (node.name) {
      case "String":
      case "JSXAttributeValue":
        if (/^["']/.test(slice(node))) {
          regions.push({
            from: node.from + 1,
            to: Math.max(node.from + 1, node.to - 1),
          });
          return;
        }
        break;
      case "TemplateString": {
        let from = node.from + 1;
        let openStart = false;
        for (let child = node.firstChild; child; child = child.nextSibling) {
          if (child.name !== "Interpolation") continue;
          regions.push({ from, to: child.from, openStart, openEnd: true });
          collectChildren(child, keysAreClasses);
          from = child.to;
          openStart = true;
        }
        regions.push({ from, to: Math.max(from, node.to - 1), openStart });
        return;
      }
      case "BinaryExpression":
        // `size === "big" && "p-4"`: only the second one is a class.
        if (node.getChild("CompareOp")) return;
        break;
      case "Property": {
        const [key] = node.getChildren("String");
        const isKey = key && /^\s*:/.test(text.slice(key.to, key.to + 20));
        for (let child = node.firstChild; child; child = child.nextSibling) {
          if (isKey && child.from === key.from && !keysAreClasses) continue;
          collect(child, keysAreClasses);
        }
        return;
      }
    }
    collectChildren(node, keysAreClasses);
  };
  const collectChildren = (node: SyntaxNode, keysAreClasses: boolean) => {
    for (let child = node.firstChild; child; child = child.nextSibling) {
      collect(child, keysAreClasses);
    }
  };

  const parser = /\.[cm]?ts$/i.test(path) ? typescript : jsx;
  parser.parse(text).iterate({
    enter: ({ name, node }) => {
      if (name === "JSXAttribute") {
        const attribute = node.getChild("JSXIdentifier");
        if (!attribute || !CLASS_ATTRIBUTE.test(slice(attribute))) return;
        collectChildren(node, true);
        return false;
      }
      if (name === "CallExpression") {
        const callee = node.getChild("VariableName");
        const args = node.getChild("ArgList");
        if (!callee || !args) return;
        const helper = slice(callee);
        if (!JOINERS.has(helper) && !VARIANT_HELPERS.has(helper)) return;
        collectChildren(args, JOINERS.has(helper));
        return false;
      }
    },
  });
  return regions;
};

const htmlRegions = (text: string) => {
  const regions: ClassRegion[] = [];
  htmlParser.parse(text).iterate({
    enter: ({ name, node }) => {
      if (name !== "Attribute") return;
      const attribute = node.getChild("AttributeName");
      const value = node.getChild("AttributeValue");
      if (!attribute || !value) return;
      if (text.slice(attribute.from, attribute.to).toLowerCase() !== "class") {
        return;
      }
      const quoted = /^["']/.test(text.slice(value.from, value.to));
      if (quoted) {
        regions.push({
          from: value.from + 1,
          to: Math.max(value.from + 1, value.to - 1),
        });
      }
    },
  });
  return regions;
};

/** The classes of each `@apply` in a stylesheet, comments left out. */
const applyRegions = (text: string) => {
  const code = text.replace(/\/\*[\s\S]*?(?:\*\/|$)/g, (comment) =>
    "\0".repeat(comment.length),
  );
  return [...code.matchAll(/@apply[\s\0]+([^;{}]*)/g)].flatMap((match) => {
    const start = match.index + match[0].length - match[1].length;
    // Unfinished, `@apply` runs into the next line's declaration.
    const colon = /\n[^\n]*?[\w-]+\s*:\s/.exec(match[1]);
    const listed = colon ? match[1].slice(0, colon.index) : match[1];
    if (!listed) return [{ from: start, to: start }];
    return [...listed.matchAll(/[^\0]+/g)].map((part) => ({
      from: start + part.index,
      to: start + part.index + part[0].length,
    }));
  });
};

/** Where a file lists class names, in order. */
export const classRegions = (path: string, text: string): ClassRegion[] => {
  if (isCssFile(path)) return applyRegions(text);
  if (isHtmlFile(path)) return htmlRegions(text);
  return jsRegions(path, text);
};

/** The whole class names in a region. */
export const classTokens = (
  text: string,
  { from, to, openStart, openEnd }: ClassRegion,
): ClassToken[] =>
  [...text.slice(from, to).matchAll(/[^\s]+/g)]
    .map((match) => ({
      name: match[0],
      from: from + match.index,
      to: from + match.index + match[0].length,
    }))
    .filter(
      (token) =>
        !(openStart && token.from === from) &&
        !(openEnd && token.to === to) &&
        token.name !== "!important",
    );
