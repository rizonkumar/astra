import type { JsonNode } from "./json";

/** Which objects and lists are open: down to a level, but for the flipped ones. */
export interface Folds {
  /** Those less deep than this are open; 1 opens only the file's own. */
  level: number;
  flipped: ReadonlySet<string>;
}

export const unfoldedTo = (level: number): Folds => ({
  level,
  flipped: new Set(),
});

/** What a filter found. */
export interface JsonMatches {
  /** Values whose name or text matches. */
  hits: ReadonlySet<JsonNode>;
  /** Those with a match somewhere inside. */
  above: ReadonlySet<JsonNode>;
}

export const findMatches = (
  root: JsonNode,
  search: string,
): JsonMatches | null => {
  const query = search.trim().toLowerCase();
  if (!query) return null;
  const hits = new Set<JsonNode>();
  const above = new Set<JsonNode>();
  const visit = (node: JsonNode) => {
    if (
      // A list's numbers aren't names anyone gave.
      (typeof node.key === "string" &&
        node.key.toLowerCase().includes(query)) ||
      node.text.toLowerCase().includes(query)
    ) {
      hits.add(node);
      for (
        let parent = node.parent;
        parent && !above.has(parent);
        parent = parent.parent
      ) {
        above.add(parent);
      }
    }
    node.children.forEach(visit);
  };
  visit(root);
  return { hits, above };
};

/** While filtering, only what leads to a match starts open. */
export const isOpen = (
  node: JsonNode,
  { level, flipped }: Folds,
  matches: JsonMatches | null,
) => {
  const opens = node.depth < level && (!matches || matches.above.has(node));
  return node.children.length > 0 && opens !== flipped.has(node.id);
};

export interface JsonRow {
  node: JsonNode;
  isOpen: boolean;
  /** 1-based place among the rows with the same parent, and their number. */
  position: number;
  siblings: number;
}

/** The rows the tree shows, in order. */
export const rowsOf = (
  root: JsonNode,
  folds: Folds,
  matches: JsonMatches | null,
) => {
  const rows: JsonRow[] = [];
  const visit = (node: JsonNode, position: number, siblings: number) => {
    const open = isOpen(node, folds, matches);
    rows.push({ node, isOpen: open, position, siblings });
    if (!open) return;
    // A match that is opened by hand shows all it has.
    const children = matches?.above.has(node)
      ? node.children.filter(
          (child) => matches.hits.has(child) || matches.above.has(child),
        )
      : node.children;
    children.forEach((child, index) =>
      visit(child, index + 1, children.length),
    );
  };
  if (!matches || matches.hits.size > 0) visit(root, 1, 1);
  return rows;
};

/** Opens or closes these; those already so stay. */
export const setOpen = (
  nodes: readonly JsonNode[],
  open: boolean,
  folds: Folds,
  matches: JsonMatches | null,
): Folds => {
  const flipped = new Set(folds.flipped);
  for (const node of nodes) {
    if (node.children.length === 0 || isOpen(node, folds, matches) === open) {
      continue;
    }
    if (!flipped.delete(node.id)) flipped.add(node.id);
  }
  return { ...folds, flipped };
};

/** The levels there are to open: the deepest object or list, at most `max`. */
export const levelsOf = (root: JsonNode, max: number) => {
  let deepest = 0;
  const visit = (node: JsonNode) => {
    if (deepest >= max || node.children.length === 0) return;
    deepest = Math.max(deepest, node.depth + 1);
    node.children.forEach(visit);
  };
  visit(root);
  return deepest;
};

/** The next row after `from`, going round, whose name starts with `typed`. */
export const findTyped = (
  rows: readonly JsonRow[],
  from: number,
  typed: string,
) => {
  const wanted = typed.toLowerCase();
  // The first letter moves on; the ones after it may stay on the same row.
  const first = typed.length === 1 ? 1 : 0;
  for (let step = first; step < rows.length + first; step++) {
    const index = (Math.max(from, 0) + step) % rows.length;
    const { key, text } = rows[index].node;
    // What is in a list goes by its text.
    const name = typeof key === "string" ? key : text;
    if (name.toLowerCase().startsWith(wanted)) return index;
  }
  return -1;
};

const LEAD = 20;

/** Text cut for a row, around the match if that is far along. */
export const cutAround = (text: string, search: string, max: number) => {
  const query = search.trim().toLowerCase();
  const match = query ? text.toLowerCase().indexOf(query) : -1;
  const from = match > LEAD * 2 ? match - LEAD : 0;
  const cut = text.slice(from, from + max);
  const start = match === -1 ? -1 : match - from;
  return {
    before: (from > 0 ? "…" : "") + (start < 0 ? cut : cut.slice(0, start)),
    match: start < 0 ? "" : cut.slice(start, start + query.length),
    after:
      (start < 0 ? "" : cut.slice(start + query.length)) +
      (from + max < text.length ? "…" : ""),
  };
};
