/**
 * Pure layout and scale maths for the minimap, kept apart from the DOM so it
 * can be unit-tested. All lengths are CSS pixels unless a name ends in `Dev`
 * (device pixels).
 */

export type MinimapRender = "blocks" | "text";
export type MinimapSize = "proportional" | "fit";
export type MinimapSlider = "mouseover" | "always";

export const MINIMAP = {
  /** The whole strip, including its 1px left border. */
  width: 72,
  border: 1,
  paddingLeft: 5,
  paddingRight: 6,
  /** Columns past this are never drawn (VS Code's `maxColumn`). */
  maxColumns: 120,
  /** One document line in the minimap. */
  lineHeight: 2,
  /**
   * Width of one character. Blocks are one device pixel on a 2x screen, so
   * 120 columns fit the strip; text mode draws real glyphs and needs a full
   * CSS pixel per character (and shows fewer columns).
   */
  charWidth: { blocks: 0.5, text: 1 } satisfies Record<MinimapRender, number>,
  /** The slider never gets shorter than this. */
  minSliderHeight: 8,
  /** Below this editor width the minimap hides itself. */
  minEditorWidth: 400,
  /** Below this window width (tablets, phones) it hides too. */
  minWindowWidth: 900,
} as const;

/** Width available to the characters. */
export const innerWidth = () =>
  MINIMAP.width - MINIMAP.border - MINIMAP.paddingLeft - MINIMAP.paddingRight;

/** How many columns of a line are drawn. */
export const visibleColumns = (
  render: MinimapRender,
  width = innerWidth(),
  cap: number = MINIMAP.maxColumns,
) => Math.max(0, Math.min(cap, Math.floor(width / MINIMAP.charWidth[render])));

/**
 * Height of one line in device pixels. Proportional keeps every line
 * `lineHeight` tall (rounded to whole device pixels so rows stay crisp); fit
 * shrinks lines when the file is taller than the pane, and never grows them.
 */
export const rowHeightDev = (
  lines: number,
  paneHeight: number,
  size: MinimapSize,
  dpr: number,
) => {
  const natural = Math.max(1, Math.round(MINIMAP.lineHeight * dpr));
  if (size === "proportional" || lines <= 0) return natural;
  const fit = (paneHeight * dpr) / lines;
  return Math.min(natural, fit);
};

/**
 * The drawn part of a row: a block shorter than the row, so lines read as
 * separate strokes with a one-device-pixel gap.
 */
export const blockHeightDev = (rowDev: number) =>
  rowDev >= 2 ? rowDev - Math.max(1, Math.round(rowDev / 4)) : rowDev;

export interface LayoutInput {
  /** Lines in the document. */
  lines: number;
  /** Height of the editor's visible area (and of the minimap). */
  paneHeight: number;
  /** First visible document line, 0-based and fractional. */
  topLine: number;
  /** Visible document lines (fractional). */
  visibleLines: number;
  scrollTop: number;
  /** scrollHeight − clientHeight of the editor. */
  maxScrollTop: number;
  size: MinimapSize;
  dpr: number;
}

export interface Layout {
  /** Row height in device pixels (may be fractional in fit mode). */
  rowDev: number;
  /** Row height in CSS pixels. */
  rowHeight: number;
  /** Minimap content scrolled out above the pane, in whole device pixels. */
  scrollDev: number;
  /** The same, in CSS pixels. */
  scroll: number;
  /** Whether the minimap is taller than the pane and scrolls with the editor. */
  scrolls: boolean;
  sliderTop: number;
  sliderHeight: number;
  /** Minimap pixels per editor scroll pixel while dragging the slider. */
  dragRatio: number;
  /** First and last (exclusive) document lines with a row in the pane, 0-based. */
  firstLine: number;
  endLine: number;
}

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));

/**
 * Where everything sits for one frame. When the minimap is taller than the
 * pane it scrolls proportionally, as in VS Code: the slider moves from the
 * top of the pane to the bottom as the editor scrolls from start to end, and
 * the minimap content is offset so the slider stays over the lines it shows.
 */
export const computeLayout = (input: LayoutInput): Layout => {
  const { lines, paneHeight, topLine, visibleLines, dpr } = input;
  const rowDev = rowHeightDev(lines, paneHeight, input.size, dpr);
  const rowHeight = rowDev / dpr;
  const contentHeight = lines * rowHeight;
  const naturalSlider = Math.max(
    MINIMAP.minSliderHeight,
    visibleLines * rowHeight,
  );
  const sliderHeight = Math.min(paneHeight, naturalSlider);
  const scrolls = contentHeight > paneHeight;

  let sliderTop: number;
  let scroll: number;
  let dragRatio: number;
  if (scrolls) {
    const maxSliderTop = Math.max(0, paneHeight - sliderHeight);
    const progress =
      input.maxScrollTop > 0
        ? clamp(input.scrollTop / input.maxScrollTop, 0, 1)
        : 0;
    sliderTop = progress * maxSliderTop;
    scroll = clamp(
      topLine * rowHeight - sliderTop,
      0,
      Math.max(0, contentHeight - paneHeight),
    );
    dragRatio = input.maxScrollTop > 0 ? maxSliderTop / input.maxScrollTop : 0;
  } else {
    scroll = 0;
    sliderTop = topLine * rowHeight;
    // Moving the slider by one row scrolls the editor by one line.
    dragRatio =
      visibleLines > 0 && input.maxScrollTop > 0
        ? (rowHeight * visibleLines) / (paneHeight || 1)
        : 0;
  }

  // Whole device pixels, so a scroll shifts rows without resampling them.
  const scrollDev = Math.round(scroll * dpr);
  scroll = scrollDev / dpr;
  sliderTop = clamp(sliderTop, 0, Math.max(0, paneHeight - sliderHeight));
  const firstLine = clamp(Math.floor(scrollDev / rowDev), 0, lines);
  const endLine = clamp(
    Math.ceil((scrollDev + paneHeight * dpr) / rowDev) + 1,
    0,
    lines,
  );
  return {
    rowDev,
    rowHeight,
    scrollDev,
    scroll,
    scrolls,
    sliderTop,
    sliderHeight,
    dragRatio,
    firstLine,
    endLine,
  };
};

/** The document line (0-based) under a point `y` pixels from the top of the pane. */
export const lineAtY = (y: number, layout: Layout, lines: number) =>
  clamp(
    Math.floor((y + layout.scroll) / layout.rowHeight),
    0,
    Math.max(0, lines - 1),
  );

/** Device-pixel top of a line's row in the pane (may be negative or past the end). */
export const rowTopDev = (line: number, layout: Layout) =>
  Math.floor(line * layout.rowDev) - layout.scrollDev;

/** Editor scroll position while the slider is dragged `deltaY` pixels. */
export const dragScrollTop = (
  startScrollTop: number,
  deltaY: number,
  layout: Pick<Layout, "dragRatio">,
  maxScrollTop: number,
) =>
  layout.dragRatio > 0
    ? clamp(startScrollTop + deltaY / layout.dragRatio, 0, maxScrollTop)
    : startScrollTop;

/** Device-pixel x of a column, and the width of one character. */
export const columnX = (column: number, render: MinimapRender, dpr: number) =>
  Math.floor(column * MINIMAP.charWidth[render] * dpr);

export const charWidthDev = (render: MinimapRender, dpr: number) =>
  Math.max(1, Math.round(MINIMAP.charWidth[render] * dpr));

/**
 * Visual columns of a line, tabs expanded, up to `maxColumns`: for each
 * character offset the column it starts at, and -1 once past the cap.
 */
export const columnsOf = (
  text: string,
  tabSize: number,
  maxColumns: number,
) => {
  const columns: number[] = [];
  let column = 0;
  for (let i = 0; i < text.length && column < maxColumns; i++) {
    columns.push(column);
    column += text.charCodeAt(i) === 9 ? tabSize - (column % tabSize) : 1;
  }
  return columns;
};

/** Whether the strip should hide to give a narrow editor its width back. */
export const shouldCollapse = (editorWidth: number, windowWidth: number) =>
  windowWidth < MINIMAP.minWindowWidth ||
  (editorWidth > 0 && editorWidth < MINIMAP.minEditorWidth);
