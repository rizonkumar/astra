import type { SyntaxNode, Tree } from "@lezer/common";

import { parseJsx, type Component } from "./jsx";

export type ProjectFiles = ReadonlyMap<string, string>;

const CODE = /\.(?:[jt]sx?|mjs|mts)$/;
const SKIPPED =
  /(?:^|\/)(?:node_modules|dist|build|out|coverage|\.next|\.git)\//;

export const isCodeFile = (path: string) =>
  CODE.test(path) && !SKIPPED.test(path);

const withoutExtension = (path: string) =>
  path.replace(/\.(?:[jt]sx?|mjs|mts|css)$/, "").replace(/\/index$/, "");

const join = (folder: string, relative: string) => {
  const parts = folder ? folder.split("/") : [];
  for (const part of relative.split("/")) {
    if (part === "..") parts.pop();
    else if (part && part !== ".") parts.push(part);
  }
  return parts.join("/");
};

/**
 * Whether `specifier`, written in `from`, means `path`. An alias such as
 * `@/components/card` is matched by its end, since its root is in a config.
 */
export const importsFile = (from: string, specifier: string, path: string) => {
  const target = withoutExtension(path);
  if (specifier.startsWith(".")) {
    const folder = from.split("/").slice(0, -1).join("/");
    return withoutExtension(join(folder, specifier)) === target;
  }
  const alias = /^(?:@|~|#|src|\$\w*)\/?(.+)$/.exec(specifier)?.[1];
  if (!alias) return false;
  const end = withoutExtension(alias.replace(/^\/+/, ""));
  return target === end || target.endsWith(`/${end}`);
};

interface ImportedName {
  /** What the other file calls it; "default" or "*". */
  imported: string;
  local: string;
}

interface Import {
  specifier: string;
  names: ImportedName[];
  /** `export { A } from`, which passes the name on. */
  reexport: boolean;
}

const readGroup = (code: string): ImportedName[] =>
  code
    .replace(/[{}]/g, "")
    .split(",")
    .flatMap((item) => {
      const words = item
        .trim()
        .replace(/^type\s+/, "")
        .split(/\s+/);
      if (!words[0]) return [];
      return [{ imported: words[0], local: words[2] ?? words[0] }];
    });

export const readImports = (tree: Tree, text: string): Import[] => {
  const slice = (node: SyntaxNode) => text.slice(node.from, node.to);
  const found: Import[] = [];
  for (const node of [
    ...tree.topNode.getChildren("ImportDeclaration"),
    ...tree.topNode.getChildren("ExportDeclaration"),
  ]) {
    const from = node.getChild("String");
    if (!from) continue;
    const reexport = node.name === "ExportDeclaration";
    const names: ImportedName[] = [];
    const group = node.getChild(reexport ? "ExportGroup" : "ImportGroup");
    if (group) names.push(...readGroup(slice(group)));
    if (node.getChild("Star")) {
      const local = node.getChild("VariableDefinition");
      names.push({ imported: "*", local: local ? slice(local) : "*" });
    } else if (!reexport) {
      const local = node.getChild("VariableDefinition");
      if (local) names.push({ imported: "default", local: slice(local) });
    }
    found.push({ specifier: slice(from).slice(1, -1), names, reexport });
  }
  return found;
};

interface LazyImport {
  specifier: string;
  imported: string;
  /** The variable it is kept in; null for `export default lazy(…)`. */
  local: string | null;
  exported: boolean;
}

const LAZY = /^(?:React\.)?lazy$|^dynamic$/;
const DYNAMIC_IMPORT =
  /\bimport\(\s*(?:\/\*[^]*?\*\/\s*)*(["'`])([^"'`]+)\1\s*,?\s*\)/;
/** `{ default: module.Card }`, `(module) => module.Card` or `({ Card }) => Card`. */
const PICKED = [
  /\bdefault\s*:\s*(?:\w+\.)?(\w+)/,
  /=>\s*\w+\.(\w+)/,
  /\}\s*\)\s*=>\s*(\w+)/,
];

/** Components loaded when they show: `lazy(() => import("./card"))`. */
const readLazyImports = (tree: Tree, text: string) => {
  const found: LazyImport[] = [];
  tree.iterate({
    enter: ({ name, node }) => {
      const callee = node.firstChild;
      if (name !== "CallExpression" || !callee) return;
      if (!LAZY.test(text.slice(callee.from, callee.to))) return;
      const code = text.slice(node.from, node.to);
      const loaded = DYNAMIC_IMPORT.exec(code);
      if (!loaded) return;
      const picked = PICKED.map(
        (pattern) => pattern.exec(code.replace(loaded[0], "import()"))?.[1],
      ).find(Boolean);
      const parent = node.parent;
      const definition =
        parent?.name === "VariableDeclaration"
          ? node.prevSibling?.prevSibling
          : null;
      const exported =
        (definition ? parent?.parent : parent)?.name === "ExportDeclaration";
      if (!definition && !exported) return;
      found.push({
        specifier: loaded[2],
        imported: picked ?? "default",
        local: definition ? text.slice(definition.from, definition.to) : null,
        exported,
      });
    },
  });
  return found;
};

const countTags = (tree: Tree, text: string, names: Set<string>) => {
  let count = 0;
  tree.iterate({
    enter: ({ name, node }) => {
      if (name !== "JSXOpenTag" && name !== "JSXSelfClosingTag") return;
      const tag = node.firstChild?.nextSibling;
      if (tag && names.has(text.slice(tag.from, tag.to))) count++;
    },
  });
  return count;
};

/**
 * How many times the project's code uses a component: in its own file, and in
 * the files that import it, also lazily or through an index file that passes
 * it on.
 */
export const countUsages = (
  files: ProjectFiles,
  path: string,
  component: Component,
) => {
  const trees = new Map<string, Tree>();
  const parsed = (file: string) => {
    const known = trees.get(file);
    if (known) return known;
    const tree = parseJsx(files.get(file)!);
    trees.set(file, tree);
    return tree;
  };
  let count = component.name
    ? countTags(parsed(path), files.get(path)!, new Set([component.name]))
    : 0;

  const seen = new Set<string>();
  const follow = (source: string, exported: string[]) => {
    const key = `${source}:${exported.join()}`;
    if (seen.has(key) || exported.length === 0) return;
    seen.add(key);
    const base = withoutExtension(source).split("/").at(-1)!;
    for (const [file, text] of files) {
      if (file === source || !isCodeFile(file) || !text.includes(base)) {
        continue;
      }
      const locals = new Set<string>();
      const passedOn: string[] = [];
      for (const item of readImports(parsed(file), text)) {
        if (!importsFile(file, item.specifier, source)) continue;
        for (const { imported, local } of item.names) {
          if (imported === "*") {
            if (item.reexport) {
              passedOn.push(...exported.filter((name) => name !== "default"));
            } else exported.forEach((name) => locals.add(`${local}.${name}`));
          } else if (exported.includes(imported)) {
            if (item.reexport) passedOn.push(local);
            else locals.add(local);
          }
        }
      }
      for (const item of readLazyImports(parsed(file), text)) {
        if (!exported.includes(item.imported)) continue;
        if (!importsFile(file, item.specifier, source)) continue;
        if (item.local) locals.add(item.local);
        if (item.exported) passedOn.push(item.local ?? "default");
      }
      if (locals.size > 0) count += countTags(parsed(file), text, locals);
      follow(file, passedOn);
    }
  };
  follow(path, [
    ...component.exportedAs,
    ...(component.isDefault ? ["default"] : []),
  ]);
  return count;
};

/** The stylesheet a CSS module's import name stands for. */
export const moduleStylesheet = (
  files: ProjectFiles,
  path: string,
  object: string,
) => {
  const text = files.get(path)!;
  for (const { specifier, names } of readImports(parseJsx(text), text)) {
    if (!/\.module\.css$/.test(specifier)) continue;
    if (!names.some(({ local }) => local === object)) continue;
    const matches = [...files.keys()].filter(
      (file) =>
        file.endsWith(".module.css") && importsFile(path, specifier, file),
    );
    return matches.length === 1 ? matches[0] : null;
  }
  return null;
};
