import {
  getCSSLanguageService,
  InsertTextFormat,
  newCSSDataProvider,
  TextDocument,
  type CompletionItem,
  type LanguageService,
  type MarkupContent,
} from "vscode-css-languageservice";

import { classRegions, classTokens, type ClassRegion } from "./class-regions";
import type {
  ClassDescription,
  Rgba,
  StyleColor,
  StyleCompletion,
  StyleCompletions,
  StyleHover,
  StyleProblem,
  StyleRange,
  StyleText,
  ThemeValues,
} from "./protocol";
import { isCssFile, type TailwindSetup } from "./style-files";
import { CSS_VARIABLE, splitClass, Tailwind } from "./tailwind";

const MAX_COLORS = 1_000;
const MAX_PROBLEMS = 200;
/** CompletionItemKind values worth telling apart. */
const KINDS: Record<number, StyleCompletion["type"]> = {
  3: "function",
  6: "variable",
  10: "property",
  14: "keyword",
  16: "constant",
};

const AT_RULES = [
  ["@apply", "Uses utility classes inside your own CSS."],
  ["@theme", "Your design tokens: colours, fonts, spacing and breakpoints."],
  ["@utility", "Adds a utility class of your own."],
  ["@variant", "Applies a variant, such as dark or hover, to styles here."],
  ["@custom-variant", "Adds a variant of your own."],
  ["@source", "Another place Tailwind looks for class names."],
  ["@plugin", "Loads a JavaScript plugin."],
  ["@config", "Loads a JavaScript configuration file."],
  ["@reference", "Uses another file's theme without repeating its CSS."],
].map(([name, description]) => ({ name, description }));

/** The ones that go inside a rule. */
const RULES_IN_RULES = new Set(["@apply", "@variant"]);

const isInRule = (text: string, position: number) => {
  const before = text.slice(0, position).replace(/\/\*[\s\S]*?(?:\*\/|$)/g, "");
  return before.split("{").length > before.split("}").length;
};

const createCss = (tailwind: boolean) => {
  const service = getCSSLanguageService({
    clientCapabilities: {
      textDocument: {
        completion: {
          completionItem: { documentationFormat: ["plaintext"] },
        },
        hover: { contentFormat: ["plaintext"] },
      },
    },
    ...(tailwind && {
      customDataProviders: [
        newCSSDataProvider({ version: 1.1, atDirectives: AT_RULES }),
      ],
      useDefaultDataProvider: true,
    }),
  });
  service.configure({ validate: true, lint: { unknownAtRules: "ignore" } });
  return service;
};

/** `${1:name}` and `$0` as the editor's own snippet fields. */
export const toSnippet = (text: string) =>
  text
    .replace(/\$\{\d+\|([^,|}]*)[^}]*\}/g, "${$1}")
    .replace(/\$\{\d+:([^}]*)\}/g, "${$1}")
    .replace(/\$\{?\d+\}?/g, "${}");

const plainText = (
  value: string | MarkupContent | { value: string } | undefined,
) => (typeof value === "string" ? value : value?.value)?.trim() || undefined;

const blank = (text: string) => " ".repeat(text.length);

/**
 * The text with what only Tailwind and CSS modules understand written in a
 * way CSS can parse. Nothing moves: every position stays the same.
 */
const readable = (text: string) =>
  text
    // --spacing(4)
    .replace(/--([a-z]+)\(/g, (_, name: string) => `xx${name}(`)
    // @import "tailwindcss" source("../src") prefix(tw);
    .replace(
      /(@import\s+(?:"[^"\n]*"|'[^'\n]*'|url\([^)\n]*\)))([^;{}]*)/g,
      (_, start: string, options: string) =>
        start +
        options.replace(
          /\b(?:(?:prefix|source|theme)\([^)]*\)|important\b)/g,
          blank,
        ),
    )
    // theme(colors.red.500 / 50%)
    .replace(
      /\btheme\(([^"'()\n-][^"'()\n]*)\)/g,
      (_, path: string) => `theme(${"x".repeat(path.length)})`,
    )
    // @media screen(md)
    .replace(
      /(@media\s+screen)(\([^)\n]*\))/g,
      (_, start: string, name: string) => start + blank(name),
    )
    .replace(/(?<![\w-])composes(?=\s*:)/g, "--compos");

/**
 * What the editor knows about CSS and Tailwind classes. Runs in a worker;
 * every call brings the file's text, so it holds no state of the editor's.
 */
export class StyleService {
  private css: LanguageService = createCss(false);
  private tailwind: Tailwind | null = null;
  private variables = new Map<string, string>();
  private round = 0;

  /** `loadTheme` gives Tailwind's default theme. */
  constructor(private readonly loadTheme: () => Promise<string>) {}

  /**
   * Takes the project's stylesheets. A stylesheet that doesn't parse, as
   * happens while typing, leaves what was known before.
   */
  setProject = async (files: StyleText[], setup: TailwindSetup) => {
    const round = ++this.round;
    this.variables = new Map(
      files.flatMap(({ text }) =>
        [...text.matchAll(CSS_VARIABLE)].map(
          ([, name, value]) => [name, value.trim()] as const,
        ),
      ),
    );
    if ((setup !== null) !== (this.tailwind !== null)) {
      this.css = createCss(setup !== null);
    }
    if (!setup) {
      this.tailwind = null;
      return;
    }
    const theme = await this.loadTheme();
    const load = (from: StyleText[]) =>
      Tailwind.load(from, setup, theme).catch(() => null);
    const loaded = await load(files);
    if (round !== this.round) return;
    this.tailwind = loaded ?? this.tailwind ?? (await load([]));
  };

  describe = (names: string[]): ClassDescription[] =>
    names.map(
      (name) =>
        this.tailwind?.describe(name) ?? {
          name,
          variants: [],
          important: false,
          sets: [],
        },
    );

  /** The theme's named colours and text sizes; null without Tailwind. */
  themeValues = (): ThemeValues | null => this.tailwind?.themeValues() ?? null;

  /** A class that sets `property` to `css`; `token` names a theme colour. */
  classFor = (
    property: string,
    value: { css: string; token?: string },
    rootPx: number,
  ): string | null => this.tailwind?.classFor(property, value, rootPx) ?? null;

  private parse(path: string, text: string) {
    const document = TextDocument.create(
      `file:///${path}`,
      "css",
      1,
      readable(text),
    );
    return { document, sheet: this.css.parseStylesheet(document) };
  }

  private tokens(path: string, text: string) {
    if (!this.tailwind) return [];
    return classRegions(path, text).map((region) => classTokens(text, region));
  }

  problems = (path: string, text: string): StyleProblem[] => {
    const found: Omit<StyleProblem, "line" | "column">[] = [];
    if (isCssFile(path)) {
      const { document, sheet } = this.parse(path, text);
      for (const problem of this.css.doValidation(document, sheet)) {
        const from = document.offsetAt(problem.range.start);
        found.push({
          from,
          to: Math.max(document.offsetAt(problem.range.end), from),
          severity: problem.severity === 1 ? "error" : "warning",
          message: problem.message,
          source: "css",
        });
      }
    }
    for (const tokens of this.tokens(path, text)) {
      this.checkClasses(tokens, isCssFile(path), found);
    }
    return found
      .sort((a, b) => a.from - b.from)
      .slice(0, MAX_PROBLEMS)
      .map((problem) => {
        const before = text.slice(0, problem.from);
        const lineStart = before.lastIndexOf("\n") + 1;
        return {
          ...problem,
          line: before.split("\n").length,
          column: problem.from - lineStart + 1,
        };
      });
  };

  private checkClasses(
    tokens: ReturnType<typeof classTokens>,
    /** Tailwind refuses to build an `@apply` of a class it doesn't know. */
    inApply: boolean,
    found: Omit<StyleProblem, "line" | "column">[],
  ) {
    const tailwind = this.tailwind!;
    for (const [index, { name, from, to }] of tokens.entries()) {
      if (!tailwind.has(name)) {
        if (inApply && !tailwind.partial) {
          found.push({
            from,
            to,
            severity: "error",
            message: `Tailwind has no class "${name}"`,
            source: "tailwind",
          });
        }
        continue;
      }
      for (const earlier of tokens.slice(0, index)) {
        const sets =
          earlier.name === name ? [] : tailwind.conflict(earlier.name, name);
        if (!sets) continue;
        found.push({
          from,
          to,
          severity: "warning",
          message:
            earlier.name === name
              ? `"${name}" is here twice`
              : `"${earlier.name}" and "${name}" both set ${sets.join(", ")}, so only one of them applies`,
          source: "tailwind",
        });
        break;
      }
    }
  }

  colors = (path: string, text: string): StyleColor[] => {
    const found: StyleColor[] = [];
    if (isCssFile(path)) {
      const { document, sheet } = this.parse(path, text);
      for (const { range, color } of this.css.findDocumentColors(
        document,
        sheet,
      )) {
        const from = document.offsetAt(range.start);
        const to = document.offsetAt(range.end);
        found.push({ from, to, css: text.slice(from, to), value: color });
      }
    }
    for (const { name, from, to } of this.tokens(path, text).flat()) {
      const css = this.tailwind!.colorOf(name);
      if (css) found.push({ from, to, css });
    }
    return found.sort((a, b) => a.from - b.from).slice(0, MAX_COLORS);
  };

  /** `color` written the way the text at `range` writes its colour. */
  recolor = (
    path: string,
    text: string,
    { from, to }: StyleRange,
    color: Rgba,
  ): string | null => {
    const { document, sheet } = this.parse(path, text);
    const options = this.css
      .getColorPresentations(document, sheet, color, {
        start: document.positionAt(from),
        end: document.positionAt(to),
      })
      .map(({ label }) => label);
    const format = (value: string) =>
      /^#|^[a-z]+(?=\()/i.exec(value)?.[0].toLowerCase().replace(/a$/, "");
    const wanted = format(text.slice(from, to)) ?? "#";
    return (
      options.find((option) => format(option) === wanted) ?? options[0] ?? null
    );
  };

  completions = (
    path: string,
    text: string,
    position: number,
  ): StyleCompletions | null => {
    if (this.tailwind) {
      const region = classRegions(path, text).find(
        ({ from, to }) => from <= position && position <= to,
      );
      if (region) return this.classCompletions(text, region, position);
    }
    return isCssFile(path) ? this.cssCompletions(path, text, position) : null;
  };

  private classCompletions(
    text: string,
    { from, to }: ClassRegion,
    position: number,
  ): StyleCompletions {
    const [typed] = /\S*$/.exec(text.slice(from, position))!;
    const { start, options } = this.tailwind!.complete(typed);
    // The rest of a word the cursor is in is replaced too. In "ho|ver:p-2"
    // that is the variant, and only another variant can take its place.
    const rest = typed ? /^\S*/.exec(text.slice(position, to))![0] : "";
    const [variant] = splitClass(typed.slice(start) + rest).variants;
    const inVariant = variant !== undefined && rest !== "";
    return {
      from: position - typed.length + start,
      to:
        position +
        (inVariant ? variant.length + 1 - (typed.length - start) : rest.length),
      options: inVariant ? options.filter((option) => option.variant) : options,
      complete: false,
    };
  }

  private cssCompletions(
    path: string,
    text: string,
    position: number,
  ): StyleCompletions | null {
    const { document, sheet } = this.parse(path, text);
    const { items } = this.css.doComplete(
      document,
      document.positionAt(position),
      sheet,
    );
    const [word] = /[@:#.!]?[\w-]*$/.exec(text.slice(0, position))!;
    let from: number | null = null;
    let to = position;
    const options = items.map((item): StyleCompletion => {
      const edit = item.textEdit;
      if (edit && from === null) {
        const range = "range" in edit ? edit.range : edit.replace;
        from = document.offsetAt(range.start);
        to = document.offsetAt(range.end);
      }
      return this.toCompletion(item);
    });
    // The service only offers the variables of this file.
    if (/var\(\s*(?:--[\w-]*)?$/.test(text.slice(0, position))) {
      const known = new Set(options.map(({ label }) => label));
      for (const [name, value] of this.variables) {
        if (known.has(name)) continue;
        options.push({
          label: name,
          type: "variable",
          detail: value,
          insert: name,
        });
      }
    }
    // The service only offers at-rules outside of a rule.
    if (this.tailwind && word.startsWith("@") && isInRule(text, position)) {
      const known = new Set(options.map(({ label }) => label));
      for (const { name, description } of AT_RULES) {
        if (!RULES_IN_RULES.has(name) || known.has(name)) continue;
        options.push({
          label: name,
          type: "keyword",
          insert: name,
          info: description,
        });
      }
    }
    if (options.length === 0) return null;
    return {
      from: from ?? position - word.length,
      to,
      options,
      complete: true,
    };
  }

  private toCompletion(item: CompletionItem): StyleCompletion {
    const text = item.textEdit?.newText ?? item.insertText ?? item.label;
    const isSnippet = item.insertTextFormat === InsertTextFormat.Snippet;
    const documentation = plainText(item.documentation);
    // For a colour name the documentation is the colour itself.
    const isColor = item.kind === 16;
    return {
      label: item.label,
      type: KINDS[item.kind ?? 0] ?? "keyword",
      insert: isSnippet ? toSnippet(text) : text,
      ...(isSnippet && { snippet: true }),
      ...(isColor && documentation && { color: documentation }),
      ...(!isColor && documentation && { info: documentation }),
    };
  }

  hover = (path: string, text: string, position: number): StyleHover | null => {
    for (const { name, from, to } of this.tokens(path, text).flat()) {
      if (position < from || position > to) continue;
      const code = this.tailwind!.cssOf(name);
      return code ? { from, to, code } : null;
    }
    if (!isCssFile(path)) return null;
    const { document, sheet } = this.parse(path, text);
    const found = this.css.doHover(
      document,
      document.positionAt(position),
      sheet,
    );
    if (!found?.range) return null;
    const parts = Array.isArray(found.contents)
      ? found.contents
      : [found.contents];
    const shown = parts.map(plainText).filter(Boolean).join("\n\n");
    if (!shown) return null;
    return {
      from: document.offsetAt(found.range.start),
      to: document.offsetAt(found.range.end),
      text: shown,
    };
  };
}
