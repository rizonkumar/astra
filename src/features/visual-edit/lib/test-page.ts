import { hashText, lineAt } from "./edits";
import type { PageElement } from "./page-element";
import { findTarget, planChanges } from "./plan";
import type { TailwindLookup } from "./classes";
import type { Changes, StyleProperty } from "./types";

/** For tests: `|` in a file marks the element's `<`. */
export const readMark = (marked: string) => {
  const at = marked.indexOf("|<");
  return { at, text: marked.replace("|<", "<") };
};

export const pageElementAt = (
  path: string,
  text: string,
  at: number,
  overrides: Partial<PageElement> = {},
): PageElement => ({
  tag: /^<([\w-]+)/.exec(text.slice(at))![1],
  text: "",
  hasElements: false,
  selector: "#root > *",
  html: "<x>",
  path: "/",
  components: [],
  classes: [],
  id: null,
  source: {
    kind: "module",
    file: path,
    line: lineAt(text, at),
    column: at - Math.max(text.lastIndexOf("\n", at - 1), -1),
    hash: hashText(text),
  },
  count: 1,
  styles: {},
  hasBorder: false,
  rules: [],
  rootPx: 16,
  hasParent: true,
  ...overrides,
});

/** Plans a change to the marked element and gives the files as they'd be. */
export const planAt = async (
  marked: string,
  changes: Omit<Changes, "styles"> & {
    styles?: Partial<Record<StyleProperty, string>>;
  },
  {
    path = "src/App.tsx",
    others = {},
    tailwind = null,
    ...overrides
  }: Partial<Omit<PageElement, "path">> & {
    path?: string;
    others?: Record<string, string>;
    tailwind?: TailwindLookup | null;
  } = {},
) => {
  const { at, text } = readMark(marked);
  const files = new Map([[path, text], ...Object.entries(others)]);
  const element = pageElementAt(path, text, at, overrides);
  const target = findTarget(files, element);
  const plan = await planChanges({
    files,
    target,
    element,
    tailwind,
    changes: {
      text: changes.text,
      styles: Object.fromEntries(
        Object.entries(changes.styles ?? {}).map(([name, css]) => [
          name,
          css.startsWith("@")
            ? { css: "#123456", token: css.slice(1) }
            : { css },
        ]),
      ),
    },
  });
  const after = (file: string) =>
    plan.files.find((change) => change.path === file)?.after ?? null;
  return { plan, target, after, text: after(path) };
};
