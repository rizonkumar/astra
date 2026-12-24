import {
  foldNodeProp,
  language,
  StreamLanguage,
  syntaxTree,
} from "@codemirror/language";
import type { EditorState, Text } from "@codemirror/state";

type Tree = ReturnType<typeof syntaxTree>;
type SyntaxNode = Tree["topNode"];

/** A block of code: the line that opens it and the last line inside it (1-based). */
export interface Scope {
  line: number;
  end: number;
}

/** Their opening line is the declaration's, not the one with the brace. */
const DECLARATIONS = new Set([
  "FunctionDeclaration",
  "FunctionExpression",
  "ArrowFunction",
  "MethodDeclaration",
  "ClassDeclaration",
  "ClassExpression",
  "InterfaceDeclaration",
  "EnumDeclaration",
  "NamespaceDeclaration",
  "FunctionDefinition",
  "ClassDefinition",
]);

/** They fold, but their first line says nothing about where you are. */
const NOT_A_SCOPE =
  /Comment|String|^(?:Paragraph|Blockquote|FencedCode|CodeBlock|ListItem|HTMLBlock|LinkReference|HorizontalRule|ProcessingInstructionBlock)$/;

const OPENS_ALONE = /^\s*[{[(]+\s*$/;

const headingLevel = (name: string) => {
  const level = /^(?:ATX|Setext)Heading(\d)$/.exec(name)?.[1];
  return level ? Number(level) : null;
};

/** Where a declaration starts, after its decorators. */
const startOf = (node: SyntaxNode) => {
  let child = node.firstChild;
  while (child?.name === "Decorator") child = child.nextSibling;
  return child?.from ?? node.from;
};

const openingLine = (doc: Text, node: SyntaxNode) => {
  const own = doc.lineAt(node.from);
  const { parent } = node;
  if (!parent) return own.number;
  if (DECLARATIONS.has(parent.name)) {
    return Math.min(doc.lineAt(startOf(parent)).number, own.number);
  }
  // A brace on a line of its own: what it belongs to is above it.
  return OPENS_ALONE.test(own.text) && !parent.type.isTop
    ? doc.lineAt(parent.from).number
    : own.number;
};

interface Heading {
  line: number;
  level: number;
}

const headings = new WeakMap<Tree, Heading[]>();

/** A Markdown document's headings; its tree doesn't nest what is under them. */
const headingsOf = (doc: Text, tree: Tree) => {
  let found = headings.get(tree);
  if (!found) {
    found = [];
    for (let node = tree.topNode.firstChild; node; node = node.nextSibling) {
      const level = headingLevel(node.name);
      if (level) found.push({ line: doc.lineAt(node.from).number, level });
    }
    headings.set(tree, found);
  }
  return found;
};

const headingScopes = (doc: Text, tree: Tree, line: number): Scope[] => {
  const all = headingsOf(doc, tree);
  const scopes: Scope[] = [];
  let level = 7;
  let index = all.length;
  while (index > 0 && all[index - 1].line >= line) index--;
  for (let at = index - 1; at >= 0 && level > 1; at--) {
    const heading = all[at];
    if (heading.level >= level) continue;
    ({ level } = heading);
    // Nothing between here and `line` ends it, or it wouldn't be reached.
    let next = index;
    while (next < all.length && all[next].level > level) next++;
    const end = next < all.length ? all[next].line - 1 : doc.lines;
    scopes.unshift({ line: heading.line, end });
  }
  return scopes;
};

const treeScopes = (state: EditorState, tree: Tree, line: number): Scope[] => {
  const { doc } = state;
  const { from, text } = doc.line(line);
  const position = from + (text.length - text.trimStart().length);
  const scopes: Scope[] = [];
  for (
    let node: SyntaxNode | null = tree.resolveInner(position, 1);
    node;
    node = node.parent
  ) {
    const fold:
      ((node: SyntaxNode, state: EditorState) => unknown) | undefined =
      node.type.prop(foldNodeProp);
    if (!fold || NOT_A_SCOPE.test(node.name) || !fold(node, state)) continue;
    const opens = openingLine(doc, node);
    if (opens >= line) continue;
    scopes.unshift({ line: opens, end: doc.lineAt(node.to).number });
  }
  return scopes;
};

/** How far the lines around are read in a language without a nested tree. */
const MAX_LINES_BACK = 2_000;
const MAX_LINES_AHEAD = 60;
/** Comments and preprocessor lines sit at any indentation. */
const SKIPPED = /^\s*(?:#|\/\/|$)/;
const ONLY_CLOSES = /^\s*[)\]}>;,]+\s*$/;

const indentOf = (text: string, tabSize: number) => {
  let indent = 0;
  for (const char of text) {
    if (char === "\t") indent += tabSize - (indent % tabSize);
    else if (char === " ") indent++;
    else break;
  }
  return indent;
};

/** Blocks by indentation, for grammars that only split a line into tokens. */
const indentScopes = (state: EditorState, line: number): Scope[] => {
  const { doc, tabSize } = state;
  let indent = 0;
  for (
    let number = line;
    number <= Math.min(doc.lines, line + MAX_LINES_AHEAD);
    number++
  ) {
    const { text } = doc.line(number);
    if (SKIPPED.test(text)) continue;
    indent = indentOf(text, tabSize);
    // The line that closes a block still belongs to it.
    if (/^\s*[)\]}]/.test(text)) indent++;
    break;
  }

  const scopes: Scope[] = [];
  const first = Math.max(1, line - MAX_LINES_BACK);
  /** Looking for what the brace (or the parameters) at this indent belong to. */
  let above: number | null = null;
  for (
    let number = line - 1;
    number >= first && (indent > 0 || above !== null);
    number--
  ) {
    const { text } = doc.line(number);
    if (SKIPPED.test(text)) continue;
    const own = indentOf(text, tabSize);
    if (above !== null) {
      if (own > above) continue;
      if (own === above) scopes[0].line = number;
      above = null;
      if (own >= indent) continue;
    }
    if (own >= indent || ONLY_CLOSES.test(text)) continue;
    indent = own;
    scopes.unshift({ line: number, end: endByIndent(state, line, own) });
    if (OPENS_ALONE.test(text) || /^\s*\)/.test(text)) above = own;
  }
  return scopes;
};

/**
 * The last line of the block opened at `indent`, if that is close below
 * `line`; else a line far enough down to be out of the way.
 */
const endByIndent = (state: EditorState, line: number, indent: number) => {
  const { doc, tabSize } = state;
  const last = Math.min(doc.lines, line + MAX_LINES_AHEAD);
  let end = line;
  for (let number = line; number <= last; number++) {
    const { text } = doc.line(number);
    if (SKIPPED.test(text)) continue;
    if (indentOf(text, tabSize) <= indent) {
      return /^\s*[)\]}]/.test(text) ? number : end;
    }
    end = number;
  }
  return last;
};

/**
 * The blocks around a line, outermost first, each opened on an earlier line.
 * Blocks opened on the same line count once.
 */
export const enclosingScopes = (state: EditorState, line: number): Scope[] => {
  const grammar = state.facet(language);
  if (!grammar) return [];
  let scopes: Scope[];
  // A stream parser's tree is one flat row of tokens.
  if (grammar instanceof StreamLanguage) {
    scopes = indentScopes(state, line);
  } else {
    const tree = syntaxTree(state);
    scopes = treeScopes(state, tree, line);
    if (grammar.name === "markdown") {
      scopes = [...headingScopes(state.doc, tree, line), ...scopes];
    }
  }
  const byLine = new Map<number, Scope>();
  for (const scope of scopes) {
    const known = byLine.get(scope.line);
    if (!known || known.end < scope.end) byLine.set(scope.line, scope);
  }
  return [...byLine.values()].sort((a, b) => a.line - b.line);
};

/**
 * Which opening lines stay on top. `lineAtRow` is the line under the place
 * of each row: a row shows while the text under it is still in its block.
 */
export const stickyScopes = (
  maxRows: number,
  lineAtRow: (row: number) => number,
  scopesOf: (line: number) => Scope[],
): Scope[] => {
  const rows: Scope[] = [];
  while (rows.length < maxRows) {
    const scopes = scopesOf(lineAtRow(rows.length));
    const next = scopes.at(rows.length);
    if (!next || rows.some((row, index) => scopes[index].line !== row.line)) {
      break;
    }
    rows.push(next);
  }
  return rows;
};
