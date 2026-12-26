import { projectFile } from "@/features/preview/lib/preview-messages";
import { isSecretPath } from "@/lib/secret-paths";

import { planClasses, type TailwindLookup } from "./classes";
import {
  editRule,
  namesFor,
  normalizeSelector,
  readRules,
  specificity,
  type CssRule,
} from "./css";
import {
  applyEdits,
  editsBetween,
  hashText,
  lineAt,
  mapPosition,
  offsetAt,
  trimEdit,
  type TextEdit,
} from "./edits";
import {
  attributeValue,
  editHtmlStyle,
  elementByTrail,
  htmlClasses,
  htmlElementAt,
  htmlStyleNames,
  htmlText,
  parseHtml,
  type HtmlElement,
} from "./html";
import {
  addClassAttribute,
  componentOf,
  editInlineStyle,
  elementAt,
  elementOnLine,
  isInList,
  jsxClasses,
  jsxStyleNames,
  jsxText,
  parseJsx,
  type ClassList,
  type JsxElement,
  type StaticText,
} from "./jsx";
import type { PageElement, PageRule } from "./page-element";
import { editText, shownText, squash } from "./text";
import {
  CannotEdit,
  isSafeValue,
  PROPERTY_LABELS,
  type Changes,
  type StyleProperty,
  type StyleValue,
} from "./types";
import {
  countUsages,
  isCodeFile,
  moduleStylesheet,
  type ProjectFiles,
} from "./usages";

/** The page runs an older or newer version of the file than Flint has. */
export class OutOfStep extends Error {}

/** The element's place in the project's code. */
export interface Target {
  kind: "jsx" | "html";
  path: string;
  /** The file's text when the element was found, and where its `<` is. */
  text: string;
  at: number;
  tag: string;
  line: number;
  component: string | null;
  /** How often the code uses that component; 1 when it isn't shared. */
  usages: number;
  /** A layout shows on every page under it. */
  isLayout: boolean;
}

const STALE =
  "The page is running a different version of this file. Wait for it to update or reload it, then select the element again.";

const RELOAD =
  "This part of the page was made by older code. Reload the page, then select it again.";

/** The one project file the page's path stands for. */
const findFile = (
  files: ProjectFiles,
  reported: string,
  hash: string | null,
) => {
  const path = projectFile(reported);
  if (!path || !isCodeFile(path) || isSecretPath(path)) return null;
  if (files.has(path)) return path;
  // The dev server's root may be a folder of the project, or above it.
  const candidates = [...files.keys()].filter(
    (file) =>
      isCodeFile(file) &&
      (hash === null || hashText(files.get(file)!) === hash),
  );
  const inside = candidates.filter((file) => file.endsWith(`/${path}`));
  if (inside.length > 0) return inside.length === 1 ? inside[0] : null;
  return (
    candidates
      .filter((file) => path.endsWith(`/${file}`))
      .sort((a, b) => b.length - a.length)[0] ?? null
  );
};

/** A file's earlier texts, oldest first. */
export type Versions = (path: string) => string[];

/**
 * A hot update keeps elements that were made by older code. Finds one in that
 * code, and follows it to `text`.
 */
const followFromOlder = (
  path: string,
  text: string,
  element: PageElement,
  versions: string[],
): number => {
  const { source, tag } = element;
  if (source.kind !== "module") throw new Error("Not made by a module");
  const from = versions.findLastIndex((old) => hashText(old) === source.hash);
  const old = versions[from];
  let at =
    old === undefined || source.column === null
      ? null
      : offsetAt(old, source.line, source.column);
  if (at === null || !elementAt(parseJsx(old), old, at, tag)) {
    throw new CannotEdit(RELOAD);
  }
  const steps = [...versions.slice(from), text];
  for (let step = 1; step < steps.length && at !== null; step++) {
    at = mapPosition(at, editsBetween(steps[step - 1], steps[step]));
  }
  if (at === null) throw new CannotEdit(RELOAD);
  return at;
};

const findJsx = (
  files: ProjectFiles,
  element: PageElement,
  versions: Versions,
): Target => {
  const { source, tag } = element;
  if (source.kind !== "module") throw new Error("Not made by a module");
  const now = source.now ?? source.hash;
  const path = findFile(files, source.file, now);
  if (!path) {
    throw new CannotEdit(
      "The code that makes this element isn't in the project.",
    );
  }
  const text = files.get(path)!;
  if (now !== null && hashText(text) !== now) throw new OutOfStep(STALE);
  const tree = parseJsx(text);
  const at =
    source.hash !== now
      ? followFromOlder(path, text, element, versions(path))
      : source.column === null
        ? elementOnLine(tree, text, source.line, tag)
        : offsetAt(text, source.line, source.column);
  const found = at === null ? null : elementAt(tree, text, at, tag);
  if (!found || at === null) {
    // With the same text this is a wrapper, a clone or `createElement`.
    if (source.hash === null) throw new OutOfStep(STALE);
    throw new CannotEdit(`Flint can't tell which code makes this <${tag}>.`);
  }
  if (isInList(found, text)) {
    throw new CannotEdit(
      "This is one item of a list the code makes from data, so a change here would change every item.",
    );
  }
  const component = componentOf(tree, found, text);
  const usages = component ? countUsages(files, path, component) : 1;
  return {
    kind: "jsx",
    path,
    text,
    at,
    tag,
    line: lineAt(text, at),
    component: component?.name ?? null,
    usages: Math.max(usages, 1),
    isLayout: /(?:^|\/)layout\.[jt]sx?$/.test(path),
  };
};

/** The files a static server could have answered `path` with. */
const pageFiles = (pathname: string) => {
  let path: string;
  try {
    path = decodeURIComponent(pathname.replace(/[?#].*$/, ""));
  } catch {
    return [];
  }
  path = path.replace(/^\/+/, "");
  if (path.split("/").includes("..")) return [];
  const names =
    path === "" || path.endsWith("/")
      ? [`${path}index.html`]
      : /\.html?$/i.test(path)
        ? [path]
        : [`${path}.html`, `${path}/index.html`];
  return names.flatMap((name) => [
    name,
    ...["public", "src", "site", "www"].map((folder) => `${folder}/${name}`),
  ]);
};

const matchesPage = (
  found: HtmlElement,
  text: string,
  element: PageElement,
) => {
  if (found.tag !== element.tag) return false;
  const id = attributeValue(found, text, "id");
  if (id !== null && id !== element.id) return false;
  const classes = attributeValue(found, text, "class")?.split(/\s+/) ?? [];
  return classes.every((name) => !name || element.classes.includes(name));
};

const findHtml = (files: ProjectFiles, element: PageElement): Target => {
  const { source } = element;
  if (source.kind !== "html") throw new Error("Not made by HTML");
  const path = pageFiles(element.path).find((file) => files.has(file));
  if (!path) {
    throw new CannotEdit("Flint can't tell which file this page comes from.");
  }
  const text = files.get(path)!;
  const found = elementByTrail(parseHtml(text), text, source.trail);
  if (!found || !matchesPage(found, text, element)) {
    throw new CannotEdit(
      `This element isn't in ${path} as the page shows it. A script may have made it.`,
    );
  }
  return {
    kind: "html",
    path,
    text,
    at: found.node.from,
    tag: element.tag,
    line: lineAt(text, found.node.from),
    component: null,
    usages: 1,
    isLayout: false,
  };
};

/** Finds the element in the project; says why when it can't be edited there. */
export const findTarget = (
  files: ProjectFiles,
  element: PageElement,
  versions: Versions = () => [],
): Target => {
  switch (element.source.kind) {
    case "module":
      return findJsx(files, element, versions);
    case "html":
      return findHtml(files, element);
    case "library":
      throw new CannotEdit(
        "This element comes from a package, so its code isn't in the project.",
      );
    case "unknown":
      throw new CannotEdit(
        "Flint can't tell which code makes this element. It works for React and plain HTML pages.",
      );
  }
};

/** The target in the file's newer text, or null when that place changed. */
export const followTarget = (
  target: Target,
  text: string,
  edits: TextEdit[],
): Target | null => {
  if (text === target.text) return target;
  const at = mapPosition(target.at, edits);
  if (at === null) return null;
  const found =
    target.kind === "jsx"
      ? elementAt(parseJsx(text), text, at, target.tag)
      : htmlElementAt(parseHtml(text), text, at, target.tag);
  return found && { ...target, text, at, line: lineAt(text, at) };
};

type Found =
  { kind: "jsx"; element: JsxElement } | { kind: "html"; element: HtmlElement };

const locate = (
  kind: Target["kind"],
  text: string,
  at: number,
  tag: string,
) => {
  const element =
    kind === "jsx"
      ? elementAt(parseJsx(text), text, at, tag)
      : htmlElementAt(parseHtml(text), text, at, tag);
  if (!element) throw new OutOfStep(STALE);
  return { kind, element } as Found;
};

const textOf = ({ kind, element }: Found, text: string): StaticText =>
  kind === "jsx" ? jsxText(element, text) : htmlText(element, text);

const classesOf = ({ kind, element }: Found, text: string): ClassList =>
  kind === "jsx" ? jsxClasses(element, text) : htmlClasses(element, text);

/** The classes the code gives the element without a condition. */
export const classNames = (target: Target) =>
  classesOf(
    locate(target.kind, target.text, target.at, target.tag),
    target.text,
  ).tokens.map(({ name }) => name);

/** The text the panel can change, or why it can't. */
export const editableText = (
  target: Target,
  element: PageElement,
): { text: string } | { reason: string } => {
  try {
    const found = locate(target.kind, target.text, target.at, target.tag);
    const shown = shownText(textOf(found, target.text).chars);
    if (element.hasElements || squash(element.text) !== shown) {
      return { reason: "The code changes this text when the page runs." };
    }
    return { text: shown };
  } catch (error) {
    if (error instanceof CannotEdit) return { reason: error.message };
    throw error;
  }
};

export type Place = "text" | "tailwind" | "css" | "inline";

export interface PlannedChange {
  what: "text" | StyleProperty;
  place: Place;
  path: string;
  /** "p-6", ".card" or "style". */
  detail: string;
}

export interface Refusal {
  what: "text" | StyleProperty;
  reason: string;
}

export interface FileChange {
  path: string;
  before: string;
  after: string;
}

export interface Plan {
  files: FileChange[];
  changes: PlannedChange[];
  refusals: Refusal[];
  /** Said beside the changes. */
  notes: string[];
  /** Elements on this page that will look different. */
  onPage: number;
  /** A stylesheet rule that styles more than this element. */
  sharedRule: string | null;
}

/** The project's text while a plan is put together. */
class Draft {
  readonly texts = new Map<string, string>();

  constructor(
    private readonly files: ProjectFiles,
    readonly path: string,
    public at: number,
  ) {}

  read = (path: string) => this.texts.get(path) ?? this.files.get(path) ?? "";

  write(path: string, edits: TextEdit[]) {
    const text = this.read(path);
    const small = edits
      .flatMap((edit) => trimEdit(text, edit) ?? [])
      .sort((a, b) => a.from - b.from);
    if (small.length === 0) return;
    this.texts.set(path, applyEdits(text, small));
    // A `<style>` above the element moves it.
    if (path === this.path) this.at = mapPosition(this.at, small) ?? this.at;
  }
}

/** Every plain rule the project's stylesheets and `<style>` tags have. */
const projectRules = (
  files: ProjectFiles,
  page: string,
  read: Draft["read"],
) => {
  const rules: (CssRule & { path: string })[] = [];
  for (const path of files.keys()) {
    if (!/\.css$/i.test(path) || /(?:^|\/)node_modules\//.test(path)) continue;
    if (/\.module\.css$/i.test(path)) continue;
    rules.push(...readRules(read(path)).map((rule) => ({ ...rule, path })));
  }
  if (/\.html?$/i.test(page)) {
    const text = read(page);
    parseHtml(text).iterate({
      enter: ({ name, node }) => {
        if (name !== "StyleText") return;
        rules.push(
          ...readRules(text.slice(node.from, node.to), node.from).map(
            (rule) => ({ ...rule, path: page }),
          ),
        );
      },
    });
  }
  return rules;
};

const STATE =
  /:(?:hover|focus|focus-visible|focus-within|active|visited|checked|disabled|target|open|popover-open)\b/;

/** Higher wins: important, then outside of layers, then the selector. */
const strength = (rule: PageRule, property: StyleProperty) =>
  (rule.important.includes(property) ? 1e15 : 0) +
  (rule.layered ? 0 : 1e12) +
  Math.max(0, ...rule.matched.map(specificity));

/** About this element: by class or id, or the only one with its tag. */
const isOwn = (rule: PageRule) =>
  rule.matched.some(
    (selector) =>
      !STATE.test(selector) &&
      !/(?:^|[\s>+~])\*$/.test(selector) &&
      (rule.count === 1 || /[.#][\w-]+[^\s>+~]*$/.test(selector)),
  );

/** The rule that should carry a property, or null for an inline style. */
const ruleFor = (element: PageElement, property: StyleProperty) => {
  const rules = element.rules
    .map((rule, order) => ({ rule, order }))
    .filter(({ rule }) => !rule.matched.every((part) => STATE.test(part)));
  const strongest = (list: typeof rules) =>
    list.reduce<(typeof rules)[number] | null>(
      (best, item) =>
        !best || strength(item.rule, property) >= strength(best.rule, property)
          ? item
          : best,
      null,
    );
  const winner = strongest(
    rules.filter(({ rule }) => rule.sets.includes(property)),
  );
  if (winner?.rule.conditional) {
    throw new CannotEdit(
      `This is set for some screens or settings only, in ${winner.rule.selector}.`,
    );
  }
  if (winner && isOwn(winner.rule)) return winner.rule;
  const best = strongest(
    rules.filter(({ rule }) => !rule.conditional && isOwn(rule)),
  );
  if (!best) return null;
  if (!winner) return best.rule;
  const by =
    strength(best.rule, property) - strength(winner.rule, property) ||
    best.order - winner.order;
  return by > 0 ? best.rule : null;
};

/** The element's own style decides a property unless a rule is important. */
const isInline = (
  { kind, element }: Found,
  text: string,
  { rules }: PageElement,
  property: StyleProperty,
) => {
  const names =
    kind === "jsx"
      ? jsxStyleNames(element, text)
      : htmlStyleNames(element, text);
  return (
    namesFor(property).some((name) => names.includes(name)) &&
    !rules.some(({ important }) => important.includes(property))
  );
};

/** The rule of the element's CSS module classes to change for `properties`. */
const moduleRule = (
  { read, path: from }: Draft,
  files: ProjectFiles,
  { modules }: ClassList,
  properties: StyleProperty[],
) => {
  const names = properties.flatMap(namesFor);
  const rules = modules.flatMap(({ object, name }) => {
    const path = moduleStylesheet(files, from, object);
    const rule =
      path &&
      readRules(read(path)).findLast(({ selector }) => selector === `.${name}`);
    return path && rule ? [{ path, rule }] : [];
  });
  const [first] = rules;
  // Of the classes that set it, the last one in the stylesheet counts.
  return (
    rules
      .filter(({ rule }) =>
        rule.declarations.some(({ name }) => names.includes(name)),
      )
      .reduce(
        (best, item) =>
          !best || (item.path === best.path && item.rule.from > best.rule.from)
            ? item
            : best,
        undefined as typeof first | undefined,
      ) ?? first
  );
};

const ruleKey = (path: string, rule: CssRule) => `${path}\n${rule.selector}`;

/**
 * Works out the smallest change to the project's files that makes the element
 * look the way the panel does. Tailwind classes if the element uses them, then
 * its own rule in a stylesheet, then an inline style.
 */
export const planChanges = async ({
  files,
  target,
  element,
  changes,
  tailwind,
}: {
  files: ProjectFiles;
  target: Target;
  element: PageElement;
  changes: Changes;
  /** Null when the project has no Tailwind. */
  tailwind: TailwindLookup | null;
}): Promise<Plan> => {
  const draft = new Draft(files, target.path, target.at);
  const here = () =>
    locate(target.kind, draft.read(target.path), draft.at, target.tag);
  const plan: Plan = {
    files: [],
    changes: [],
    refusals: [],
    notes: [],
    onPage: element.count,
    sharedRule: null,
  };
  const { rootPx } = element;

  if (changes.text !== undefined) {
    try {
      const text = draft.read(target.path);
      const found = here();
      const { chars, insertAt } = textOf(found, text);
      if (element.hasElements || squash(element.text) !== shownText(chars)) {
        throw new CannotEdit("The code changes this text when the page runs.");
      }
      const edit = editText(chars, changes.text, insertAt, target.kind);
      if (edit) {
        draft.write(target.path, [edit]);
        plan.changes.push({
          what: "text",
          place: "text",
          path: target.path,
          detail: "",
        });
      }
    } catch (error) {
      if (!(error instanceof CannotEdit)) throw error;
      plan.refusals.push({ what: "text", reason: error.message });
    }
  }

  const styles = Object.entries(changes.styles).filter(([name, value]) =>
    isSafeValue(name as StyleProperty, value.css),
  ) as [StyleProperty, StyleValue][];
  if (styles.length === 0) return finish(plan, draft, files);

  const classes = classesOf(here(), draft.read(target.path));
  const names = [
    ...new Set([...element.classes, ...classes.tokens.map((t) => t.name)]),
  ];
  const usesTailwind =
    tailwind !== null &&
    (names.length === 0 ||
      (await tailwind.describe(names)).some(({ sets }) => sets.length > 0));

  const byPlace = (place: Place, path: string, detail: string) =>
    plan.changes.push(
      ...group.map(([what]) => ({ what, place, path, detail })),
    );
  const refuse = (error: unknown) => {
    if (!(error instanceof CannotEdit)) throw error;
    plan.refusals.push(
      ...group.map(([what]) => ({ what, reason: error.message })),
    );
  };
  /** The sides of a box go together: they share classes and a shorthand. */
  const groups = new Map<string, [StyleProperty, StyleValue][]>();
  for (const style of styles) {
    const key = /^(padding|margin)-/.exec(style[0])?.[1] ?? style[0];
    groups.set(key, [...(groups.get(key) ?? []), style]);
  }
  let group: [StyleProperty, StyleValue][] = [];
  const rules = usesTailwind
    ? []
    : projectRules(files, target.path, draft.read).map((rule) =>
        ruleKey(rule.path, rule),
      );

  for (group of groups.values()) {
    const wanted = Object.fromEntries(group);
    try {
      const text = draft.read(target.path);
      const found = here();
      const properties = group.map(([property]) => property);
      if (properties.some((name) => isInline(found, text, element, name))) {
        draft.write(
          target.path,
          found.kind === "jsx"
            ? editInlineStyle(found.element, text, wanted, rootPx)
            : editHtmlStyle(found.element, text, wanted, rootPx),
        );
        byPlace("inline", target.path, "style");
        continue;
      }
      if (usesTailwind) {
        const list = classesOf(found, text);
        const change = await planClasses(
          text,
          list,
          element.classes,
          wanted,
          tailwind,
          rootPx,
        );
        const edits = [...change.edits];
        if (change.attribute) {
          edits.push(
            found.kind === "jsx"
              ? addClassAttribute(found.element, text, change.attribute)
              : {
                  from: list.insert!.at,
                  to: list.insert!.at,
                  text: ` class="${change.attribute}"`,
                },
          );
        }
        draft.write(target.path, edits);
        byPlace("tailwind", target.path, change.added.join(" "));
        for (const name of change.variants) {
          plan.notes.push(`${name} still applies at its own size or state.`);
        }
        continue;
      }

      // A CSS module's class names are changed on the page, not in the file.
      const own = moduleRule(draft, files, classesOf(found, text), properties);
      if (own) {
        const { path, rule } = own;
        draft.write(path, editRule(draft.read(path), rule, wanted, rootPx));
        byPlace("css", path, rule.selector);
        continue;
      }

      const pageRules = new Set(
        properties.map((property) => ruleFor(element, property)),
      );
      const [pageRule] = pageRules;
      if (pageRules.size === 1 && pageRule) {
        const selector = normalizeSelector(pageRule.selector);
        const matches = rules.filter((key) => key.split("\n")[1] === selector);
        // The same selector twice: which one it is can't be told.
        if (matches.length === 1) {
          const [path] = matches[0].split("\n");
          const rule = projectRules(files, target.path, draft.read).find(
            (item) => ruleKey(item.path, item) === matches[0],
          )!;
          draft.write(path, editRule(draft.read(path), rule, wanted, rootPx));
          byPlace("css", path, rule.selector);
          if (pageRule.count > 1) {
            plan.sharedRule = rule.selector;
            plan.onPage = Math.max(plan.onPage, pageRule.count);
          }
          continue;
        }
      }
      draft.write(
        target.path,
        found.kind === "jsx"
          ? editInlineStyle(found.element, text, wanted, rootPx)
          : editHtmlStyle(found.element, text, wanted, rootPx),
      );
      byPlace("inline", target.path, "style");
    } catch (error) {
      refuse(error);
    }
  }
  return finish(plan, draft, files);
};

const finish = (plan: Plan, draft: Draft, files: ProjectFiles): Plan => ({
  ...plan,
  notes: [...new Set(plan.notes)],
  files: [...draft.texts].flatMap(([path, after]) => {
    const before = files.get(path)!;
    return before === after ? [] : [{ path, before, after }];
  }),
});

export const describeProperties = (what: (StyleProperty | "text")[]) =>
  what
    .map((name) => (name === "text" ? "text" : PROPERTY_LABELS[name]))
    .join(", ");
