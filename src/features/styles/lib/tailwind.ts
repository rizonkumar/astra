import { __unstable__loadDesignSystem as loadDesignSystem } from "tailwindcss";

import type {
  ClassDescription,
  StyleCompletion,
  StyleText,
  ThemeValue,
  ThemeValues,
} from "./protocol";
import { isCssFile, isTailwindEntry, type TailwindSetup } from "./style-files";

type DesignSystem = Awaited<ReturnType<typeof loadDesignSystem>>;

interface ClassInfo {
  /** The rule Tailwind makes for it. */
  css: string;
  /** Equal for classes that set the same properties in the same place. */
  sets: string;
  properties: string[];
  /** The colour it sets, when that is all it is about. */
  color: string | null;
}

const MAX_OPTIONS = 80;
const COLOR_PROPERTY =
  /^(?:(?:[\w-]+-)?color|fill|stroke|--tw-[\w-]*color|--tw-gradient-(?:from|via|to))$/;
const COLOR_VALUE =
  /^(?:#[\da-f]{3,8}|(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|color-mix)\(.*\)|white|black)$/i;

/** `--name: value;`, starting at the name's first dash. */
export const CSS_VARIABLE = /(?<![\w-])(--[\w-]+)\s*:\s*([^;{}]+)[;}]/g;

/** `value` with each `var()` replaced by what it stands for, if it's known. */
export const resolveVariables = (
  value: string,
  find: (name: string) => string | null | undefined,
  depth = 0,
): string => {
  const at = value.indexOf("var(");
  if (at === -1 || depth > 12) return value;
  const end = closingAt(value, at + 3);
  const inner = value.slice(at + 4, end);
  const comma = inner.indexOf(",");
  const name = (comma === -1 ? inner : inner.slice(0, comma)).trim();
  const fallback = comma === -1 ? null : inner.slice(comma + 1).trim();
  const found = find(name) ?? fallback;
  if (found === null) return value;
  return resolveVariables(
    value.slice(0, at) + found + value.slice(end + 1),
    find,
    depth + 1,
  );
};

const PACKAGE_CSS: Record<string, (theme: string) => string> = {
  tailwindcss: (theme) => `${theme}\n@tailwind utilities;`,
  "tailwindcss/index": (theme) => `${theme}\n@tailwind utilities;`,
  "tailwindcss/theme": (theme) => theme,
  "tailwindcss/utilities": () => "@tailwind utilities;",
  "tailwindcss/preflight": () => "",
};

/**
 * Stylesheets that import each other would load forever: each is read a few
 * times at most, and so is the whole set.
 */
const MAX_LOADS_OF_ONE = 5;
const MAX_LOADS = 300;

const DEFAULT_ENTRY = '@import "tailwindcss";';

const folderOf = (path: string) => path.split("/").slice(0, -1).join("/");

const joinPath = (folder: string, relative: string) => {
  const parts = folder ? folder.split("/") : [];
  for (const part of relative.split("/")) {
    if (part === "..") parts.pop();
    else if (part && part !== ".") parts.push(part);
  }
  return parts.join("/");
};

/** The end of the bracket that opens at `open`, or the end of the text. */
const closingAt = (text: string, open: number) => {
  let depth = 0;
  for (let index = open; index < text.length; index++) {
    if (text[index] === "(") depth += 1;
    else if (text[index] === ")" && --depth === 0) return index;
  }
  return text.length;
};

/** "hover:md:p-2!" as its variants, its utility and whether it is important. */
export const splitClass = (name: string) => {
  let depth = 0;
  let start = 0;
  const variants: string[] = [];
  for (let index = 0; index < name.length; index++) {
    const char = name[index];
    if (char === "[" || char === "(") depth += 1;
    else if (char === "]" || char === ")") depth -= 1;
    else if (char === ":" && depth === 0) {
      variants.push(name.slice(start, index));
      start = index + 1;
    }
  }
  const rest = name.slice(start);
  const utility = rest.replace(/^!|!$/g, "");
  return { variants, start, utility, important: utility !== rest };
};

/** The start of the classes that set a property. */
const UTILITY: Record<string, string> = {
  color: "text",
  "background-color": "bg",
  "border-color": "border",
  "font-size": "text",
  "font-weight": "font",
  "text-align": "text",
  "border-radius": "rounded",
  ...Object.fromEntries(
    ["padding", "margin"].flatMap((box) =>
      Object.entries({
        "": "",
        "-inline": "x",
        "-block": "y",
        "-top": "t",
        "-right": "r",
        "-bottom": "b",
        "-left": "l",
      }).map(([side, short]) => [`${box}${side}`, `${box[0]}${short}`]),
    ),
  ),
};

/** Tailwind 3's names for a radius in pixels; version 4 moved them. */
const RADIUS_V3: Record<number, string> = {
  2: "-sm",
  4: "",
  6: "-md",
  8: "-lg",
  12: "-xl",
  16: "-2xl",
  24: "-3xl",
};
/** Steps of Tailwind 3's spacing scale; version 4 has every one. */
const SPACING_V3 = new Set([
  0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 5, 6, 7, 8, 9, 10, 11, 12, 14, 16, 20, 24,
  28, 32, 36, 40, 44, 48, 52, 56, 60, 64, 72, 80, 96,
]);

const pixels = (css: string, rootPx: number) => {
  const match = /^(-?[\d.]+)(px|rem)?$/.exec(css.trim());
  if (!match || (!match[2] && Number(match[1]) !== 0)) return null;
  return Number(match[1]) * (match[2] === "rem" ? rootPx : 1);
};

/** What a project's Tailwind knows: its classes, their CSS and colours. */
export class Tailwind {
  private readonly infos = new Map<string, ClassInfo | null>();
  private names: string[] | null = null;
  private variants: string[] | null = null;

  private constructor(
    private readonly system: DesignSystem,
    private readonly variables: ReadonlyMap<string, string>,
    readonly setup: "css" | "config",
    /**
     * Part of the setup couldn't be read (a plugin, a package's CSS), so a
     * class it doesn't know may still exist.
     */
    readonly partial: boolean,
  ) {}

  static async load(
    files: StyleText[],
    setup: Exclude<TailwindSetup, null>,
    theme: string,
  ) {
    const css = files.filter(({ path }) => isCssFile(path));
    const byPath = new Map(css.map(({ path, text }) => [path, text]));
    const entries = css.filter(({ text }) => isTailwindEntry(text));
    const [entry] = entries;
    // Each entry file has its own classes; only the first one's are known.
    let partial = setup === "config" || entries.length > 1;
    const loads = new Map<string, number>();
    let loaded = 0;

    const system = await loadDesignSystem(entry?.text ?? DEFAULT_ENTRY, {
      base: entry ? folderOf(entry.path) : "",
      loadStylesheet: async (id, base) => {
        const known = PACKAGE_CSS[id.replace(/\.css$/, "")];
        if (known) return { path: id, base, content: known(theme) };
        const path = joinPath(base, id);
        const times = (loads.get(path) ?? 0) + 1;
        loads.set(path, times);
        loaded += 1;
        const content =
          times > MAX_LOADS_OF_ONE || loaded > MAX_LOADS
            ? undefined
            : (byPath.get(path) ?? byPath.get(`${path}.css`));
        if (content === undefined) partial = true;
        return { path, base: folderOf(path), content: content ?? "" };
      },
      // Plugins and configuration files are code: Flint doesn't run them here.
      loadModule: async (id, base, hint) => {
        partial = true;
        return {
          path: id,
          base,
          module: hint === "config" ? {} : () => undefined,
        };
      },
    });

    const variables = new Map<string, string>();
    for (const { text } of css) {
      for (const [, name, value] of text.matchAll(CSS_VARIABLE)) {
        // The first one is `:root`'s; a dark theme's comes later.
        if (!variables.has(name)) variables.set(name, value.trim());
      }
    }
    return new Tailwind(system, variables, setup, partial);
  }

  /** A value with its `var(…)`s filled in, as far as they are known. */
  /** A variable of the project's, or of Tailwind's own theme. */
  variable = (name: string) =>
    this.variables.get(name) ??
    this.system.theme.get([name as `--${string}`]) ??
    (/^--tw-[\w-]*alpha$/.test(name) ? "100%" : null);

  private resolve = (value: string) => resolveVariables(value, this.variable);

  private infoOf(name: string): ClassInfo | null {
    const cached = this.infos.get(name);
    if (cached !== undefined) return cached;
    const [found] = this.system.candidatesToCss([name]);
    // What follows are registrations of Tailwind's own variables.
    const css = found?.split(/^@property /m)[0].trim() ?? "";
    let info: ClassInfo | null = null;
    if (css) {
      const lines = css.split("\n").map((line) => line.trim());
      const places = lines
        .slice(1)
        .filter((line) => line.endsWith("{") && !line.startsWith("@supports"));
      const declarations = lines.flatMap((line) => {
        const match = /^([\w-]+):\s*(.+);$/.exec(line);
        return match ? [{ property: match[1], value: match[2] }] : [];
      });
      const properties = [
        ...new Set(declarations.map(({ property }) => property)),
      ].sort();
      const color = declarations
        .filter(({ property }) => COLOR_PROPERTY.test(property))
        .map(({ value }) => this.resolve(value))
        .find((value) => COLOR_VALUE.test(value) && !value.includes("var("));
      info = {
        css,
        sets: [...places, ...properties].join("|"),
        properties,
        color: color ?? null,
      };
    }
    this.infos.set(name, info);
    return info;
  }

  has = (name: string) => this.infoOf(name) !== null;

  colorOf = (name: string) =>
    this.infoOf(splitClass(name).utility)?.color ?? null;

  /** The rule a class stands for, with spacing worked out. */
  cssOf(name: string) {
    const info = this.infoOf(name);
    if (!info) return null;
    const spacing = /^([\d.]+)rem$/.exec(
      this.resolve("var(--spacing)").trim(),
    )?.[1];
    return info.css.replace(
      /calc\(var\(--spacing\) \* (-?[\d.]+)\)/g,
      (whole, times: string) =>
        spacing
          ? `${Number((Number(spacing) * Number(times)).toFixed(4))}rem`
          : whole,
    );
  }

  /** What two classes both set, or null when both can apply. */
  conflict(one: string, other: string) {
    const [a, b] = [splitClass(one), splitClass(other)];
    if (a.important !== b.important) return null;
    if ([...a.variants].sort().join() !== [...b.variants].sort().join()) {
      return null;
    }
    // In version 3 `outline` and `outline-2` go together.
    if (this.setup === "config" && a.utility.startsWith("outline")) return null;
    const [first, second] = [this.infoOf(a.utility), this.infoOf(b.utility)];
    if (!first || first.sets !== second?.sets) return null;
    const shown = first.properties.filter((name) => !name.startsWith("--"));
    return shown.length > 0 ? shown : first.properties;
  }

  /** `tw:` in front of every class, when the project asks for it. */
  private get prefix() {
    return this.system.theme.prefix ?? null;
  }

  describe(name: string): ClassDescription {
    const { variants, utility, important } = splitClass(name);
    const { prefix } = this;
    if (prefix && variants[0] !== prefix) {
      return { name, variants, important, sets: [] };
    }
    return {
      name,
      variants: prefix ? variants.slice(1) : variants,
      important,
      sets:
        this.infoOf(prefix ? `${prefix}:${utility}` : utility)?.properties ??
        [],
    };
  }

  private themeGroup(
    group: "--color" | "--text" | "--radius" | "--font-weight",
  ) {
    const values: ThemeValue[] = [];
    for (const [name, css] of this.system.theme.namespace(group)) {
      if (name === null || name.includes("--")) continue;
      values.push({
        name,
        css: this.resolve(css),
        live: `var(${group}-${name}, ${css})`,
        own: this.variables.has(`${group}-${name}`),
      });
    }
    return values;
  }

  themeValues(): ThemeValues {
    // A configuration file can replace the palette, and Flint doesn't run it.
    const colors =
      this.setup === "config"
        ? []
        : this.themeGroup("--color").filter(({ css }) => COLOR_VALUE.test(css));
    return { colors, fontSizes: this.themeGroup("--text") };
  }

  classFor(
    property: string,
    { css, token }: { css: string; token?: string },
    rootPx: number,
  ) {
    const start = UTILITY[property];
    if (!start) return null;
    const names: string[] = [];
    if (token && !token.startsWith("--")) names.push(`${start}-${token}`);
    const variable = token?.startsWith("--") ? token : null;
    if (variable) names.push(`${start}-[var(${variable})]`);
    const px = pixels(css, rootPx);
    if (property === "text-align") names.push(`text-${css}`);
    if (property === "font-weight") {
      const named = this.themeGroup("--font-weight").find(
        (weight) => weight.css === css,
      );
      if (named) names.push(`font-${named.name}`);
    }
    if (property === "font-size" && px !== null) {
      const named = this.themeGroup("--text").find(
        (size) => pixels(size.css, rootPx) === px,
      );
      if (named) names.push(`text-${named.name}`);
    }
    if (property === "border-radius" && px !== null) {
      if (px === 0) names.push("rounded-none");
      else if (px >= 9999) names.push("rounded-full");
      else if (this.setup === "config") {
        if (px in RADIUS_V3) names.push(`rounded${RADIUS_V3[px]}`);
      } else {
        const named = this.themeGroup("--radius").find(
          (radius) => pixels(radius.css, rootPx) === px,
        );
        if (named) names.push(`rounded-${named.name}`);
      }
    }
    if (/^(?:padding|margin)/.test(property)) {
      if (css === "auto") names.push(`${start}-auto`);
      const step = pixels(this.resolve("var(--spacing)"), rootPx);
      if (px !== null && step) {
        const count = Math.abs(px) / step;
        const inScale =
          this.setup === "config"
            ? SPACING_V3.has(count)
            : Number.isInteger(count * 4);
        if (inScale) names.push(`${px < 0 ? "-" : ""}${start}-${count}`);
      }
    }
    names.push(`${start}-[${css.replace(/\s+/g, "_")}]`);
    const { prefix } = this;
    return (
      names
        .map((name) => (prefix ? `${prefix}:${name}` : name))
        .find((name) => this.infoOf(name)?.properties.includes(property)) ??
      null
    );
  }

  /** Classes and variants for the word typed so far, best first. */
  complete(typed: string): { options: StyleCompletion[]; start: number } {
    this.names ??= this.system.getClassList().map(([name]) => name);
    this.variants ??= this.system
      .getVariants()
      .flatMap(({ name, values, hasDash }) =>
        values.length === 0
          ? /^[\w@-]+$/.test(name)
            ? [name]
            : []
          : values.map((value) =>
              value === "DEFAULT"
                ? name
                : `${name}${hasDash ? "-" : ""}${value}`,
            ),
      );
    const { start, important } = splitClass(typed);
    const word = typed.slice(start).replace(/^!/, "");
    const opacity = /^(.+)\/([\d.]*)$/.exec(word);
    if (opacity && this.colorOf(opacity[1])) {
      return {
        start,
        options: Array.from({ length: 19 }, (_, index) => (index + 1) * 5)
          .map(String)
          .filter((amount) => amount.startsWith(opacity[2]))
          .map((amount) => this.option(`${opacity[1]}/${amount}`, important)),
      };
    }
    const starts: string[] = [];
    const contains: string[] = [];
    for (const name of this.names) {
      if (name.startsWith(word)) starts.push(name);
      else if (word.length > 2 && name.includes(word)) contains.push(name);
    }
    const inOrder = (a: string, b: string) =>
      Number(a !== word) - Number(b !== word) ||
      a.localeCompare(b, "en", { numeric: true });
    const variants = this.variants
      .filter((name) => name.startsWith(word))
      .slice(0, word ? 12 : 0)
      .map((name): StyleCompletion => ({
        label: `${name}:`,
        type: "keyword",
        insert: `${name}:`,
        variant: true,
      }));
    return {
      start,
      options: [
        ...variants,
        ...[...starts.sort(inOrder), ...contains.sort(inOrder)]
          .slice(0, MAX_OPTIONS)
          .map((name) => this.option(name, important)),
      ],
    };
  }

  private option(name: string, important: boolean): StyleCompletion {
    const info = this.infoOf(name);
    return {
      label: name,
      type: info?.color ? "constant" : "class",
      insert: important ? `!${name}` : name,
      ...(info?.color && { color: info.color }),
      ...(info && { info: this.cssOf(name) ?? undefined }),
    };
  }
}
