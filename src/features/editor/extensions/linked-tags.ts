import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import {
  EditorState,
  StateField,
  Transaction,
  type ChangeDesc,
  type Extension,
  type Text,
} from "@codemirror/state";
import type { SyntaxNode } from "@lezer/common";

interface Span {
  from: number;
  to: number;
}

/** The names of an element's opening and closing tag. */
interface Pair {
  open: Span;
  close: Span;
}

const NAME_NODE =
  /^(?:TagName|JSX(?:Identifier|Builtin|MemberExpression|NamespacedName))$/;
const OPEN_TAG = /^(?:OpenTag|JSXOpenTag|JSXFragmentTag)$/;
const CLOSE_TAG = /^(?:CloseTag|JSXCloseTag)$/;
/** What a tag's name can be made of; anything else ends the name. */
const NAME_TEXT = /^[^\s<>/"'`={}()[\];,]*$/;

/**
 * A tag's name, or the empty place for one in `<>`. Null for a tag that is
 * still being typed: the closing tag after it belongs to another element.
 */
const nameOf = (tag: SyntaxNode): Span | null => {
  const start = tag.firstChild;
  const last = tag.lastChild?.name;
  if (!start || (last !== "EndTag" && last !== "JSXEndTag")) return null;
  const name = start.nextSibling;
  return name && NAME_NODE.test(name.name)
    ? { from: name.from, to: name.to }
    : { from: start.to, to: start.to };
};

const inside = (span: Span, { from, to }: Span) =>
  span.from >= from && span.to <= to;

const sameName = (doc: Text, { open, close }: Pair) => {
  const name = doc.sliceString(open.from, open.to);
  return NAME_TEXT.test(name) && name === doc.sliceString(close.from, close.to);
};

const PARSE_MS = 20;

/** The syntax up to the end when that takes no time: the other tag is below. */
const parsedTree = (state: EditorState) => {
  const tree = syntaxTree(state);
  if (tree.length >= state.doc.length) return tree;
  return ensureSyntaxTree(state, state.doc.length, PARSE_MS) ?? tree;
};

/** The pair whose opening or closing name `span` is in, from the syntax. */
const pairAt = (state: EditorState, span: Span): Pair | null => {
  const tree = parsedTree(state);
  for (const side of [-1, 1] as const) {
    let tag: SyntaxNode | null = tree.resolveInner(span.from, side);
    // A name like `Menu.Item` is a few nodes deep.
    for (let depth = 0; tag && depth < 5; depth++) {
      if (OPEN_TAG.test(tag.name) || CLOSE_TAG.test(tag.name)) break;
      tag = tag.parent;
    }
    const first = tag?.parent?.firstChild;
    const last = tag?.parent?.lastChild;
    if (!first || !last) continue;
    if (!OPEN_TAG.test(first.name) || !CLOSE_TAG.test(last.name)) continue;
    const open = nameOf(first);
    const close = nameOf(last);
    if (!open || !close || !sameName(state.doc, { open, close })) continue;
    if (inside(span, open) || inside(span, close)) return { open, close };
  }
  return null;
};

/** Two tags whose names were deleted, to type another one: `<` and `</`. */
const isEmptied = (doc: Text, { open, close }: Pair) =>
  open.from === open.to &&
  doc.sliceString(open.from - 1, open.from) === "<" &&
  doc.sliceString(close.from - 2, close.from) === "</";

const mapPair = ({ open, close }: Pair, changes: ChangeDesc): Pair => {
  const map = ({ from, to }: Span) => ({
    from: changes.mapPos(from, -1),
    to: changes.mapPos(to, 1),
  });
  return { open: map(open), close: map(close) };
};

/**
 * The pairs being renamed. Kept over an edit because a name that was deleted
 * to type another one leaves tags the syntax no longer sees as a pair.
 */
const renaming = StateField.define<Pair[]>({
  create: () => [],
  update: (pairs, tr): Pair[] => {
    if (!tr.docChanged && !tr.selection) return pairs;
    const known = tr.docChanged ? pairsFor(tr) : pairs;
    return known
      .map((pair) => (tr.docChanged ? mapPair(pair, tr.changes) : pair))
      .filter(
        (pair) =>
          sameName(tr.state.doc, pair) &&
          (isEmptied(tr.state.doc, pair) ||
            tr.state.selection.ranges.some(
              (range) => inside(range, pair.open) || inside(range, pair.close),
            )),
      );
  },
});

const changesOf = (tr: Transaction) => {
  const changes: (Span & { insert: Text })[] = [];
  tr.changes.iterChanges((from, to, _fromB, _toB, insert) =>
    changes.push({ from, to, insert }),
  );
  return changes;
};

/** The pairs a transaction changes a name of, each once. */
const pairsFor = (tr: Transaction): Pair[] => {
  const pairs = [...tr.startState.field(renaming)];
  for (const { from, to } of changesOf(tr)) {
    const span = { from, to };
    if (
      pairs.some(({ open, close }) => inside(span, open) || inside(span, close))
    ) {
      continue;
    }
    const pair = pairAt(tr.startState, span);
    if (pair) pairs.push(pair);
  }
  return pairs;
};

/** Undoing brings back both tags by itself; other people's edits are theirs. */
const isOwnEdit = (tr: Transaction) =>
  tr.docChanged &&
  !tr.annotation(Transaction.remote) &&
  !tr.isUserEvent("undo") &&
  !tr.isUserEvent("redo");

const renameBoth = EditorState.transactionFilter.of((tr) => {
  if (!isOwnEdit(tr)) return tr;
  const changes = changesOf(tr);
  // Names are short edits; a format or a paste over the file is neither.
  if (changes.length > 100) return tr;
  const mirrored = pairsFor(tr).flatMap(({ open, close }) => {
    const touches = (span: Span) =>
      changes.filter(({ from, to }) => to >= span.from && from <= span.to);
    const [inOpen, inClose] = [touches(open), touches(close)];
    // Someone who edits both (a rename, several cursors) has done it already.
    if (inOpen.length > 0 === inClose.length > 0) return [];
    const [edited, source, target] = inOpen.length
      ? [inOpen, open, close]
      : [inClose, close, open];
    if (
      !edited.every(
        (change) =>
          inside(change, source) && NAME_TEXT.test(change.insert.toString()),
      )
    ) {
      return [];
    }
    const shift = target.from - source.from;
    return edited.map(({ from, to, insert }) => ({
      from: from + shift,
      to: to + shift,
      insert,
    }));
  });
  return mirrored.length > 0 ? [tr, { changes: mirrored }] : tr;
});

/**
 * Renaming an opening tag renames its closing tag, and the other way round,
 * in HTML and JSX. Both are one edit, so one undo takes both back.
 */
export const linkedTags: Extension = [renaming, renameBoth];
