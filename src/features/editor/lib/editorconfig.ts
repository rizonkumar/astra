/** What a project's .editorconfig files say about one file. */
export interface FileStyle {
  /** The indent's own character. */
  useTabs?: boolean;
  /** Columns of one indent. */
  indentSize?: number;
  /** Columns of a tab character. */
  tabWidth?: number;
  endOfLine?: "LF" | "CRLF";
  trimTrailingWhitespace?: boolean;
  insertFinalNewline?: boolean;
  maxLineLength?: number;
}

export interface EditorConfigFile {
  /** Path from the project's root, "packages/ui/.editorconfig". */
  path: string;
  content: string;
}

interface Section {
  matches: (path: string) => boolean;
  properties: Map<string, string>;
}

interface ParsedConfig {
  /** The folder it is in: "" or "packages/ui/". */
  folder: string;
  root: boolean;
  sections: Section[];
}

export const EDITORCONFIG_NAME = ".editorconfig";

/** A longer section name is no name, says the specification. */
const MAX_GLOB = 1024;

const literal = (text: string) => text.replace(/[\\^$.*+?()[\]{}|/]/g, "\\$&");

/** Where the brace that opens at `open` closes; -1 when it doesn't. */
const closingBrace = (glob: string, open: number) => {
  let depth = 0;
  for (let at = open; at < glob.length; at++) {
    if (glob[at] === "\\") at++;
    else if (glob[at] === "{") depth++;
    else if (glob[at] === "}" && --depth === 0) return at;
  }
  return -1;
};

/** `a,{b,c},d` as `a`, `{b,c}` and `d`. */
const splitChoices = (body: string) => {
  const choices = [""];
  let depth = 0;
  for (let at = 0; at < body.length; at++) {
    const char = body[at];
    if (char === "," && depth === 0) {
      choices.push("");
      continue;
    }
    if (char === "{") depth++;
    if (char === "}") depth--;
    choices[choices.length - 1] += char;
    if (char === "\\" && at + 1 < body.length) {
      choices[choices.length - 1] += body[++at];
    }
  }
  return choices;
};

/**
 * A section's name as a test of paths relative to its file's folder: `*`,
 * `**`, `?`, `[abc]`, `[!abc]`, `{a,b}` and `{1..9}`.
 */
export const matchGlob = (glob: string): ((path: string) => boolean) => {
  if (glob.length > MAX_GLOB) return () => false;
  /** Bounds of each `{1..9}`, in the order of their groups. */
  const ranges: [number, number][] = [];

  const translate = (text: string): string => {
    let source = "";
    for (let at = 0; at < text.length; at++) {
      const char = text[at];
      if (char === "\\" && at + 1 < text.length) {
        source += literal(text[++at]);
      } else if (text.startsWith("/**/", at)) {
        source += "(?:/|/.*/)";
        at += 3;
      } else if (char === "*") {
        let end = at;
        while (text[end + 1] === "*") end++;
        source += end > at ? ".*" : "[^/]*";
        at = end;
      } else if (char === "?") {
        source += "[^/]";
      } else if (char === "[") {
        const close = text.indexOf("]", at + 2);
        const body = text.slice(at + 1, close);
        if (close === -1 || body.includes("/")) {
          source += "\\[";
          continue;
        }
        const not = body[0] === "!";
        const set = body
          .slice(not ? 1 : 0)
          .replace(/\\(?=.)/g, "")
          .replace(/[\\\]^[]/g, "\\$&");
        // A dash is a range between two characters, and itself at an end.
        source += `[${not ? "^/" : ""}${set.replace(/^-|-$/g, "\\-")}]`;
        at = close;
      } else if (char === "{") {
        const close = closingBrace(text, at);
        if (close === -1) {
          source += "\\{";
          continue;
        }
        const body = text.slice(at + 1, close);
        const range = /^([+-]?\d+)\.\.([+-]?\d+)$/.exec(body);
        const choices = splitChoices(body);
        if (range) {
          const [a, b] = [Number(range[1]), Number(range[2])];
          ranges.push([Math.min(a, b), Math.max(a, b)]);
          source += "([+-]?\\d+)";
        } else if (choices.length === 1) {
          source += `\\{${translate(body)}\\}`;
        } else {
          source += `(?:${choices.map(translate).join("|")})`;
        }
        at = close;
      } else {
        source += literal(char);
      }
    }
    return source;
  };

  // Without a slash a name counts in every folder below.
  const anywhere = !glob.includes("/");
  const source = translate(glob.replace(/^\//, ""));
  let pattern: RegExp;
  try {
    pattern = new RegExp(`^${anywhere ? "(?:.*/)?" : ""}${source}$`, "u");
  } catch {
    return () => false;
  }
  return (path) => {
    const match = pattern.exec(path);
    return (
      match !== null &&
      ranges.every(([from, to], index) => {
        const text = match[index + 1];
        // In the choice of a `{…}` that wasn't taken.
        if (text === undefined) return true;
        return Number(text) >= from && Number(text) <= to;
      })
    );
  };
};

const parse = ({ path, content }: EditorConfigFile): ParsedConfig => {
  const config: ParsedConfig = {
    folder: path.slice(0, path.lastIndexOf("/") + 1),
    root: false,
    sections: [],
  };
  for (const raw of content.replace(/^\uFEFF/, "").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || /^[#;]/.test(line)) continue;
    const header = /^\[(.+)\](?:\s*[#;].*)?$/.exec(line);
    if (header) {
      config.sections.push({
        matches: matchGlob(header[1]),
        properties: new Map(),
      });
      continue;
    }
    const pair = /^([^=:]+?)\s*[=:]\s*(.*?)(?:\s+[#;].*)?$/.exec(line);
    if (!pair) continue;
    const key = pair[1].toLowerCase();
    const value = pair[2].toLowerCase();
    const section = config.sections.at(-1);
    if (section) section.properties.set(key, value);
    else if (key === "root") config.root = value === "true";
  }
  return config;
};

/** More columns than a screen has are a slip of the finger. */
const MAX_COLUMNS = 32;

const columns = (value: string | undefined) => {
  const count = /^\d+$/.test(value ?? "") ? Number(value) : 0;
  return count > 0 && count <= MAX_COLUMNS ? count : undefined;
};

const flag = (value: string | undefined) =>
  value === "true" ? true : value === "false" ? false : undefined;

const toStyle = (properties: Map<string, string>): FileStyle => {
  const style = properties.get("indent_style");
  const size = properties.get("indent_size");
  const useTabs =
    style === "tab" ? true : style === "space" ? false : undefined;
  const width = columns(properties.get("tab_width"));
  const asTab = size === "tab" || (useTabs && size === undefined);
  const indentSize = asTab ? width : columns(size);
  const eol = properties.get("end_of_line");
  const found: FileStyle = {
    useTabs: useTabs ?? (size === "tab" ? true : undefined),
    indentSize,
    tabWidth: width ?? indentSize,
    endOfLine: eol === "lf" ? "LF" : eol === "crlf" ? "CRLF" : undefined,
    trimTrailingWhitespace: flag(properties.get("trim_trailing_whitespace")),
    insertFinalNewline: flag(properties.get("insert_final_newline")),
    maxLineLength:
      Number(/^\d+$/.exec(properties.get("max_line_length") ?? "")) ||
      undefined,
  };
  return Object.fromEntries(
    Object.entries(found).filter(([, value]) => value !== undefined),
  );
};

const NOTHING: FileStyle = {};

/**
 * Looks up what a project's .editorconfig files say about a path. Files
 * nearer to it win, as do later sections; `root = true` ends the way up.
 */
export const readEditorConfigs = (
  files: EditorConfigFile[],
): ((path: string) => FileStyle) => {
  // From the project's root down, so the nearest speaks last.
  const configs = files
    .map(parse)
    .sort((a, b) => a.folder.length - b.folder.length);
  const known = new Map<string, FileStyle>();
  return (path) => {
    const cached = known.get(path);
    if (cached) return cached;
    const around = configs.filter(({ folder }) => path.startsWith(folder));
    const top = around.findLastIndex(({ root }) => root);
    const properties = new Map<string, string>();
    for (const { folder, sections } of around.slice(Math.max(top, 0))) {
      const relative = path.slice(folder.length);
      for (const section of sections) {
        if (!section.matches(relative)) continue;
        for (const [key, value] of section.properties) {
          if (value === "unset") properties.delete(key);
          else properties.set(key, value);
        }
      }
    }
    const style = properties.size > 0 ? toStyle(properties) : NOTHING;
    known.set(path, style);
    return style;
  };
};
