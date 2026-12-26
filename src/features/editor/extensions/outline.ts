import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import type { EditorState } from "@codemirror/state";

type SyntaxNode = ReturnType<typeof syntaxTree>["topNode"];

export type OutlineKind =
  "function" | "class" | "method" | "variable" | "type" | "rule" | "heading";

export interface OutlineItem {
  label: string;
  kind: OutlineKind;
  /** 1-based line. */
  line: number;
  /** Its last line; a heading has none, it goes on to the next one. */
  endLine?: number;
  depth: number;
}

const MAX_ITEMS = 400;
const PARSE_BUDGET_MS = 50;

const JS_SYMBOLS: Record<string, OutlineKind> = {
  FunctionDeclaration: "function",
  ClassDeclaration: "class",
  MethodDeclaration: "method",
  TypeAliasDeclaration: "type",
  InterfaceDeclaration: "type",
  EnumDeclaration: "type",
};

const NAME_NODES = new Set([
  "VariableDefinition",
  "TypeDefinition",
  "PropertyDefinition",
]);

const TOP_LEVEL = new Set(["Script", "ExportDeclaration"]);

const nameOf = (state: EditorState, node: SyntaxNode) => {
  for (let child = node.firstChild; child; child = child.nextSibling) {
    if (NAME_NODES.has(child.name)) return state.sliceDoc(child.from, child.to);
  }
  return null;
};

const firstLine = (state: EditorState, from: number, to: number) =>
  state.sliceDoc(from, to).split("\n")[0].trim();

const headingLevel = (name: string) => {
  const atx = /^ATXHeading(\d)$/.exec(name);
  if (atx) return Number(atx[1]);
  const setext = /^SetextHeading(\d)$/.exec(name);
  return setext ? Number(setext[1]) : null;
};

/** Symbol depth: how many outline-worthy ancestors enclose the node. */
const depthOf = (node: SyntaxNode) => {
  let depth = 0;
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (parent.name in JS_SYMBOLS) depth++;
  }
  return depth;
};

/** `const save = () => …` is a function to whoever looks for it. */
const kindOfVariable = (node: SyntaxNode): OutlineKind =>
  node.getChild("ArrowFunction") || node.getChild("FunctionExpression")
    ? "function"
    : "variable";

/**
 * A flat outline from the syntax tree: functions, classes, methods, types and
 * top-level variables (JS/TS), rule sets (CSS) and headings (Markdown).
 */
export const getOutline = (state: EditorState): OutlineItem[] => {
  const tree =
    ensureSyntaxTree(state, state.doc.length, PARSE_BUDGET_MS) ??
    syntaxTree(state);
  const items: OutlineItem[] = [];
  const add = (
    label: string,
    kind: OutlineKind,
    { from, to }: { from: number; to: number },
    depth: number,
  ) =>
    items.push({
      label,
      kind,
      line: state.doc.lineAt(from).number,
      ...(kind !== "heading" && { endLine: state.doc.lineAt(to).number }),
      depth,
    });

  tree.iterate({
    enter: (ref) => {
      if (items.length >= MAX_ITEMS) return false;
      const { name, node } = ref;

      const level = headingLevel(name);
      if (level !== null) {
        const text = firstLine(state, ref.from, ref.to)
          .replace(/^#+\s*/, "")
          .replace(/\s*#+$/, "");
        if (text) add(text, "heading", ref, level - 1);
        return false;
      }

      const kind = JS_SYMBOLS[name];
      if (kind) {
        const label = nameOf(state, node);
        if (label) add(label, kind, ref, depthOf(node));
        return;
      }

      if (name === "VariableDeclaration") {
        if (!node.parent || !TOP_LEVEL.has(node.parent.name)) return false;
        const label = nameOf(state, node);
        if (label) add(label, kindOfVariable(node), ref, 0);
        return false;
      }

      if (name === "RuleSet") {
        const block = node.getChild("Block");
        const selector = firstLine(state, ref.from, block?.from ?? ref.to);
        if (selector) add(selector, "rule", ref, 0);
        return false;
      }

      return;
    },
  });
  return items;
};
