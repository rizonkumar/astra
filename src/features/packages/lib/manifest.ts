/**
 * Reads a package.json and changes single packages in it, leaving everything
 * else as it was written: spacing, the order of the keys, line endings.
 */

export const SECTIONS = ["dependencies", "devDependencies"] as const;
export type Section = (typeof SECTIONS)[number];

export interface ListedPackage {
  name: string;
  range: string;
  section: Section;
}

interface Entry {
  key: string;
  /** Where the key starts, quote included. */
  start: number;
  /** Where the key ends. */
  keyEnd: number;
  value: Value;
}

interface Value {
  start: number;
  end: number;
  /** Set when it is an object. */
  entries?: Entry[];
  text?: string;
}

const STRING = /"(?:[^"\\]|\\.)*"/y;
const SPACE = /[ \t\r\n]*/y;

/** Finds the places in `text`, which `JSON.parse` has already taken. */
const readValue = (text: string, from: number): Value => {
  const skip = (at: number) => {
    SPACE.lastIndex = at;
    return at + SPACE.exec(text)![0].length;
  };
  const string = (at: number) => {
    STRING.lastIndex = at;
    return STRING.exec(text)![0];
  };
  const start = skip(from);
  const first = text[start];
  if (first === '"') {
    const raw = string(start);
    return {
      start,
      end: start + raw.length,
      text: JSON.parse(raw) as string,
    };
  }
  if (first !== "{" && first !== "[") {
    let end = start;
    while (end < text.length && !/[\s,}\]]/.test(text[end])) end++;
    return { start, end };
  }
  const close = first === "{" ? "}" : "]";
  const entries: Entry[] = [];
  let at = skip(start + 1);
  while (text[at] !== close) {
    let entry: Omit<Entry, "value"> | null = null;
    let valueAt = at;
    if (first === "{") {
      const raw = string(at);
      const keyEnd = at + raw.length;
      entry = { key: JSON.parse(raw) as string, start: at, keyEnd };
      valueAt = skip(keyEnd) + 1;
    }
    const value = readValue(text, valueAt);
    if (entry) entries.push({ ...entry, value });
    at = skip(value.end);
    if (text[at] === ",") at = skip(at + 1);
  }
  return { start, end: at + 1, ...(first === "{" && { entries }) };
};

type Root = Value & { entries: Entry[] };

const readRoot = (text: string): Root | null => {
  try {
    const parsed: unknown = JSON.parse(text);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return null;
    }
    return readValue(text, 0) as Root;
  } catch {
    return null;
  }
};

const sectionOf = (root: Root, section: Section) =>
  root.entries.find(({ key }) => key === section);

/** The packages in the order they are written; null when it isn't valid JSON. */
export const readPackages = (text: string): ListedPackage[] | null => {
  const root = readRoot(text);
  return (
    root &&
    SECTIONS.flatMap((section) =>
      (sectionOf(root, section)?.value.entries ?? []).flatMap(
        ({ key, value }) =>
          value.text === undefined
            ? []
            : [{ name: key, range: value.text, section }],
      ),
    )
  );
};

const cut = (text: string, from: number, to: number, put = "") =>
  text.slice(0, from) + put + text.slice(to);

/** The object without its entry at `index`, with one comma less. */
const dropEntry = (
  text: string,
  { start, end, entries }: Root,
  index: number,
) => {
  const entry = entries[index];
  if (index < entries.length - 1) {
    return cut(text, entry.start, entries[index + 1].start);
  }
  if (index > 0)
    return cut(text, entries[index - 1].value.end, entry.value.end);
  return cut(text, start, end, "{}");
};

export const removePackage = (
  text: string,
  name: string,
  section: Section,
): string => {
  const root = readRoot(text);
  const found = root && sectionOf(root, section);
  const list = found?.value.entries;
  const index = list?.findIndex(({ key }) => key === name) ?? -1;
  if (!root || !found || !list || index === -1) return text;
  // As npm does: no packages, no section.
  if (list.length === 1) {
    return dropEntry(text, root, root.entries.indexOf(found));
  }
  return dropEntry(text, found.value as Root, index);
};

/** The white space before the first key and around its colon, to write alike. */
const styleOf = (text: string, { start, entries }: Root) => {
  const first = entries[0];
  return {
    before: text.slice(start + 1, first.start),
    colon: text.slice(first.keyEnd, first.value.start),
  };
};

/** Puts `"key": value` before the entry at `index`, or at the end. */
const insertEntry = (
  text: string,
  object: Root,
  index: number,
  key: string,
  value: string,
) => {
  const { before, colon } = styleOf(text, object);
  const written = `${JSON.stringify(key)}${colon}${value}`;
  if (index < object.entries.length) {
    const { start } = object.entries[index];
    return cut(text, start, start, `${written},${before || ""}`);
  }
  const { end } = object.entries.at(-1)!.value;
  return cut(text, end, end, `,${before}${written}`);
};

const isSorted = (entries: Entry[]) =>
  entries.every(
    ({ key }, index) =>
      index === 0 || entries[index - 1].key.localeCompare(key, "en") <= 0,
  );

/** Adds the package, or gives it another range. Moves it when it was in the other section. */
export const setPackage = (
  text: string,
  name: string,
  range: string,
  section: Section,
): string => {
  const other = SECTIONS.find((candidate) => candidate !== section)!;
  const base = removePackage(text, name, other);
  const root = readRoot(base);
  if (!root) return text;
  const value = JSON.stringify(range);
  const found = sectionOf(root, section);
  const list = found?.value.entries;
  const existing = list?.find(({ key }) => key === name);
  if (existing) {
    return cut(base, existing.value.start, existing.value.end, value);
  }
  if (found && list?.length) {
    const after = isSorted(list)
      ? list.findIndex(({ key }) => key.localeCompare(name, "en") > 0)
      : -1;
    return insertEntry(
      base,
      found.value as Root,
      after === -1 ? list.length : after,
      name,
      value,
    );
  }

  // The first package of its section, laid out as the file is.
  const isEmpty = root.entries.length === 0;
  const { before, colon } = isEmpty
    ? { before: "\n  ", colon: ": " }
    : styleOf(base, root);
  const breaks = before.includes("\n");
  const indent = before.slice(before.lastIndexOf("\n") + 1);
  const inner = `${JSON.stringify(name)}${colon}${value}`;
  const object = breaks
    ? `{${before}${indent}${inner}${before}}`
    : `{${inner}}`;
  if (found) {
    return cut(base, found.value.start, found.value.end, object);
  }
  if (isEmpty) {
    return cut(base, root.start, root.end, `{\n  "${section}": ${object}\n}`);
  }
  const neighbour = root.entries.findIndex(({ key }) => key === other);
  const at =
    neighbour === -1
      ? root.entries.length
      : neighbour + (section === "devDependencies" ? 1 : 0);
  return insertEntry(base, root, at, section, object);
};

/** A package.json to begin with. */
export const newManifest = (projectName: string) => {
  const name = projectName
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 100);
  return `${JSON.stringify({ name: name || "app", private: true, version: "0.1.0", type: "module" }, null, 2)}\n`;
};
