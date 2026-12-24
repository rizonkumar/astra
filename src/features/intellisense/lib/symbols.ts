import type * as TS from "typescript";

import type { CodeSymbol, SymbolKind } from "./protocol";

type Ts = typeof TS;

/** Wrappers whose result is still the component they are given. */
const COMPONENT_WRAPPERS = new Set([
  "memo",
  "forwardRef",
  "lazy",
  "dynamic",
  "observer",
  "styled",
]);

/** The name of what a call calls: "memo" for `React.memo<Props>(…)`. */
const calleeName = (ts: Ts, node: TS.Expression): string | null => {
  if (ts.isIdentifier(node)) return node.text;
  if (ts.isCallExpression(node)) return calleeName(ts, node.expression);
  if (ts.isTaggedTemplateExpression(node)) return calleeName(ts, node.tag);
  if (!ts.isPropertyAccessExpression(node)) return null;
  // `styled.div`, but `React.memo`.
  return ts.isIdentifier(node.expression) && node.expression.text === "styled"
    ? "styled"
    : node.name.text;
};

/** What a value is under `(…)`, `as` and `satisfies`. */
const withoutWrapping = (ts: Ts, node: TS.Expression): TS.Expression =>
  ts.isParenthesizedExpression(node) ||
  ts.isAsExpression(node) ||
  ts.isSatisfiesExpression(node)
    ? withoutWrapping(ts, node.expression)
    : node;

/**
 * The functions, components, classes, methods and types a file declares, and
 * the variables at its top. Functions inside others are there too; what else
 * is local to a function isn't.
 */
export const symbolsOf = (
  ts: Ts,
  file: TS.SourceFile,
  path: string,
): CodeSymbol[] => {
  const symbols: CodeSymbol[] = [];
  const { DeclareKeyword, EqualsToken } = ts.SyntaxKind;
  const hasJsx = /\.[jt]sx$/i.test(path);

  const add = (
    name: TS.Node | undefined,
    kind: SymbolKind,
    container: string | null,
  ) => {
    if (!name) return;
    const from = name.getStart(file);
    const { line, character } = file.getLineAndCharacterOfPosition(from);
    symbols.push({
      name: file.text.slice(from, name.end).replace(/^["']|["']$/g, ""),
      kind,
      path,
      line: line + 1,
      column: character,
      length: name.end - from,
      container,
    });
  };

  const functionKind = (name: string): SymbolKind =>
    hasJsx && /^[A-Z]/.test(name) && !/^[A-Z\d_]+$/.test(name)
      ? "component"
      : "function";

  /** What a variable or class field is, from the value it gets. */
  const kindOfValue = (
    name: string,
    value: TS.Expression | undefined,
  ): SymbolKind => {
    if (!value) return "variable";
    const node = withoutWrapping(ts, value);
    if (ts.isArrowFunction(node) || ts.isFunctionExpression(node)) {
      return functionKind(name);
    }
    if (ts.isClassExpression(node)) return "class";
    if (
      (ts.isCallExpression(node) || ts.isTaggedTemplateExpression(node)) &&
      /^[A-Z]/.test(name) &&
      COMPONENT_WRAPPERS.has(calleeName(ts, node) ?? "")
    ) {
      return "component";
    }
    return "variable";
  };

  const inside = (node: TS.Node | undefined, name: string) => {
    if (node) ts.forEachChild(node, (child) => walk(child, name, false));
  };

  const walkMember = (member: TS.ClassElement, className: string) => {
    if (
      ts.isMethodDeclaration(member) ||
      ts.isGetAccessorDeclaration(member) ||
      ts.isSetAccessorDeclaration(member)
    ) {
      if (member.body) add(member.name, "method", className);
      inside(member.body, member.name.getText(file));
    } else if (ts.isPropertyDeclaration(member)) {
      const { name, initializer } = member;
      const text = name.getText(file);
      const kind = kindOfValue(text, initializer);
      if (kind === "function" || kind === "component") {
        add(name, "method", className);
      }
      if (initializer) walk(initializer, text, false);
    } else inside(member, className);
  };

  // The tree isn't bound yet, so nothing here may ask for a node's parent.
  const walk = (node: TS.Node, container: string | null, isTop: boolean) => {
    if (ts.isFunctionDeclaration(node)) {
      const name = node.name?.text;
      // Not each overload, only the one with the code.
      const isDeclared =
        file.isDeclarationFile ||
        node.modifiers?.some(({ kind }) => kind === DeclareKeyword);
      if (name && (node.body || isDeclared)) {
        add(node.name, functionKind(name), container);
      }
      inside(node.body, name ?? "default");
    } else if (ts.isClassDeclaration(node) || ts.isClassExpression(node)) {
      const name = node.name?.text ?? container ?? "default";
      if (ts.isClassDeclaration(node)) add(node.name, "class", container);
      node.members.forEach((member) => walkMember(member, name));
    } else if (
      ts.isInterfaceDeclaration(node) ||
      ts.isTypeAliasDeclaration(node)
    ) {
      add(node.name, "type", container);
    } else if (ts.isEnumDeclaration(node)) {
      add(node.name, "enum", container);
    } else if (ts.isModuleDeclaration(node)) {
      const name = node.name.text;
      if (node.body) {
        ts.forEachChild(node.body, (child) => walk(child, name, isTop));
      }
    } else if (ts.isVariableDeclaration(node)) {
      const { name, initializer } = node;
      if (ts.isIdentifier(name)) {
        const kind = kindOfValue(name.text, initializer);
        if (isTop || kind !== "variable") add(name, kind, container);
      } else if (isTop) {
        // `export const { handlers, auth } = …`
        const addNames = (pattern: TS.BindingPattern) => {
          for (const element of pattern.elements) {
            if (ts.isOmittedExpression(element)) continue;
            if (ts.isIdentifier(element.name)) {
              add(element.name, "variable", container);
            } else addNames(element.name);
          }
        };
        addNames(name);
      }
      if (initializer) {
        walk(initializer, ts.isIdentifier(name) ? name.text : container, false);
      }
    } else if (
      isTop &&
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind === EqualsToken &&
      ts.isPropertyAccessExpression(node.left) &&
      /^(?:module\.)?exports$/.test(node.left.expression.getText(file))
    ) {
      // `exports.getUser = …`
      const { name } = node.left;
      add(name, kindOfValue(name.text, node.right), container);
      walk(node.right, name.text, false);
    } else {
      // What a declaration at the top of a file is wrapped in.
      const staysTop =
        isTop &&
        (ts.isSourceFile(node) ||
          ts.isVariableStatement(node) ||
          ts.isVariableDeclarationList(node) ||
          ts.isExpressionStatement(node));
      ts.forEachChild(node, (child) => walk(child, container, staysTop));
    }
  };
  walk(file, null, true);
  return symbols;
};
