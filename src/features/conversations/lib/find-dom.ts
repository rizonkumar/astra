/** Reads the parts of a thread that find looks in, and marks what it found. */
import { findInPieces, type Piece } from "./find-text";

/** Marks the text find looks in: prompts, replies and proposed plans. */
export const FIND_REGION = "data-find";

const BLOCK_TAGS = new Set([
  "ADDRESS",
  "BLOCKQUOTE",
  "BR",
  "DIV",
  "FIGCAPTION",
  "FIGURE",
  "H1",
  "H2",
  "H3",
  "H4",
  "H5",
  "H6",
  "HEADER",
  "HR",
  "LI",
  "OL",
  "P",
  "PRE",
  "SECTION",
  "TABLE",
  "TD",
  "TH",
  "TR",
  "UL",
]);

/** Text starts on a line of its own there; code lines are `flex` spans. */
const isBlock = ({ tagName, classList }: Element) =>
  BLOCK_TAGS.has(tagName) ||
  classList.contains("flex") ||
  classList.contains("block");

/**
 * Not part of what was written: icons, line numbers, hidden words, buttons.
 * A formula is drawn, so there is no text in it to mark.
 */
const isSkipped = (element: Element) =>
  element.classList.contains("sr-only") ||
  element.classList.contains("katex") ||
  element.getAttribute("aria-hidden") === "true" ||
  element.tagName === "svg" ||
  // A button around code is a file's name in the text, which opens it.
  (element.tagName === "BUTTON" && !element.querySelector("code"));

const readPieces = (region: Element) => {
  const pieces: Piece[] = [];
  const nodes: (Text | null)[] = [];
  const edge = () => {
    if (pieces.at(-1) === null) return;
    pieces.push(null);
    nodes.push(null);
  };
  const read = (parent: Node) => {
    for (const child of parent.childNodes) {
      if (child instanceof Text) {
        pieces.push(child.data);
        nodes.push(child);
      } else if (child instanceof Element && !isSkipped(child)) {
        const block = isBlock(child);
        if (block) edge();
        read(child);
        if (block) edge();
      }
    }
  };
  read(region);
  return { pieces, nodes };
};

/** The matches in one region, as ranges of the page. */
export const findRanges = (region: Element, query: string) => {
  const { pieces, nodes } = readPieces(region);
  return findInPieces(pieces, query).map(({ start, end }) => {
    const range = document.createRange();
    range.setStart(nodes[start[0]]!, start[1]);
    range.setEnd(nodes[end[0]]!, end[1]);
    return range;
  });
};

const ALL = "flint-find";
const CURRENT = "flint-find-current";

/**
 * Every match, and the one that is shown. The find bar renders these: the
 * app's CSS compiler doesn't know `::highlight` yet and would warn.
 */
export const FIND_STYLES = `
::highlight(${ALL}) {
  background-color: color-mix(in oklab, var(--foreground) 24%, transparent);
}
::highlight(${CURRENT}) {
  background-color: var(--foreground);
  color: var(--background);
}
@media (forced-colors: active) {
  ::highlight(${ALL}) { background-color: Mark; color: MarkText; }
  ::highlight(${CURRENT}) { background-color: Highlight; color: HighlightText; }
}
`;

/** Browsers without it get the message of the current match tinted instead. */
export const canHighlight = () =>
  typeof CSS !== "undefined" &&
  "highlights" in CSS &&
  typeof Highlight !== "undefined";

/**
 * Colours the matches through the CSS Custom Highlight API, which leaves the
 * elements React made alone.
 */
export const paintMatches = (ranges: Range[], current: number) => {
  if (!canHighlight()) return;
  if (ranges.length === 0) {
    CSS.highlights.delete(ALL);
    CSS.highlights.delete(CURRENT);
    return;
  }
  const all = new Highlight();
  for (const range of ranges) all.add(range);
  CSS.highlights.set(ALL, all);
  const shown = new Highlight();
  if (ranges[current]) shown.add(ranges[current]);
  shown.priority = 1;
  CSS.highlights.set(CURRENT, shown);
};

/** Scrolls a code block or table inside the reply so the match shows in it. */
export const revealInside = (range: Range, scroller: HTMLElement) => {
  let box = range.startContainer.parentElement;
  for (; box && box !== scroller; box = box.parentElement) {
    // A folded code block hides its overflow, but can still be moved.
    if (box.tagName !== "PRE" && !box.classList.contains("overflow-x-auto")) {
      continue;
    }
    const match = range.getBoundingClientRect();
    const frame = box.getBoundingClientRect();
    if (match.top < frame.top || match.bottom > frame.bottom) {
      box.scrollTop += match.top - frame.top - box.clientHeight / 2;
    }
    if (match.left < frame.left || match.right > frame.right) {
      box.scrollLeft += match.left - frame.left - box.clientWidth / 2;
    }
  }
};
