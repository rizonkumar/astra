import { textChanges } from "@/lib/merge";

/** `text` replaces the characters `from`–`to`. */
export interface TextEdit {
  from: number;
  to: number;
  text: string;
}

export const applyEdits = (source: string, edits: TextEdit[]) => {
  let next = "";
  let at = 0;
  for (const { from, to, text } of [...edits].sort((a, b) => a.from - b.from)) {
    if (from < at) throw new Error("The edits overlap");
    next += source.slice(at, from) + text;
    at = to;
  }
  return next + source.slice(at);
};

/** A replacement without the ends that stay the same; null when all of it does. */
export const trimEdit = (source: string, edit: TextEdit): TextEdit | null => {
  const old = source.slice(edit.from, edit.to);
  if (old === edit.text) return null;
  const max = Math.min(old.length, edit.text.length);
  let start = 0;
  while (start < max && old[start] === edit.text[start]) start++;
  let end = 0;
  while (end < max - start && old.at(-1 - end) === edit.text.at(-1 - end)) {
    end++;
  }
  return {
    from: edit.from + start,
    to: edit.to - end,
    text: edit.text.slice(start, edit.text.length - end),
  };
};

/** What turns `before` into `after`, as small edits. */
export const editsBetween = (before: string, after: string): TextEdit[] => {
  if (before === after) return [];
  return textChanges(before, after).flatMap(({ from, to, insert }) => {
    const edit = trimEdit(before, { from, to, text: insert });
    return edit ? [edit] : [];
  });
};

/** Where a position of the old text is after `edits`; null inside a change. */
export const mapPosition = (position: number, edits: TextEdit[]) => {
  let shift = 0;
  for (const { from, to, text } of edits) {
    if (to <= position) shift += text.length - (to - from);
    else if (from < position) return null;
  }
  return position + shift;
};

/**
 * `edits` were made for `source`, but the file is `current` by now. Moves them
 * there, or says null when someone changed the same place.
 */
export const rebaseEdits = (
  source: string,
  current: string,
  edits: TextEdit[],
): TextEdit[] | null => {
  if (source === current) return edits;
  const changes = editsBetween(source, current);
  const moved: TextEdit[] = [];
  for (const edit of edits) {
    let shift = 0;
    for (const change of changes) {
      if (change.to < edit.from) {
        shift += change.text.length - (change.to - change.from);
      } else if (change.from <= edit.to) return null;
    }
    moved.push({ ...edit, from: edit.from + shift, to: edit.to + shift });
  }
  return moved;
};

/** The page and the file may differ in line breaks and a byte-order mark. */
export const toLf = (text: string) =>
  text.replace(/^\ufeff/, "").replace(/\r\n?/g, "\n");

/** FNV-1a over UTF-16 units; the page's script has the same one. */
export const hashText = (text: string) => {
  let hash = 0x811c9dc5;
  const plain = toLf(text);
  for (let index = 0; index < plain.length; index++) {
    hash = Math.imul(hash ^ plain.charCodeAt(index), 0x01000193);
  }
  return (hash >>> 0).toString(16);
};

/** The offset of a line and column, both from 1; null outside the text. */
export const offsetAt = (text: string, line: number, column: number) => {
  let start = text.charCodeAt(0) === 0xfeff ? 1 : 0;
  for (let at = 1; at < line; at++) {
    const next = text.indexOf("\n", start);
    if (next === -1) return null;
    start = next + 1;
  }
  const offset = start + column - 1;
  return offset <= text.length ? offset : null;
};

export const lineAt = (text: string, offset: number) =>
  text.slice(0, offset).split("\n").length;
