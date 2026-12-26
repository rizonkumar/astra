import { highlightingFor, syntaxTree } from "@codemirror/language";
import { forEachDiagnostic } from "@codemirror/lint";
import {
  getSearchQuery,
  searchPanelOpen,
  type SearchQuery,
} from "@codemirror/search";
import type { EditorState, Extension } from "@codemirror/state";
import {
  EditorView,
  ViewPlugin,
  type PluginValue,
  type ViewUpdate,
} from "@codemirror/view";
import { highlightTree, type Highlighter } from "@lezer/highlight";

import { subscribeAppliedTheme } from "@/lib/appearance/runtime";

import { reviewLineMarks } from "../review";
import { glyphAtlas } from "./glyphs";
import { alphaShift, colorReader, css, packPixel, type Rgba } from "./palette";
import {
  MINIMAP,
  blockHeightDev,
  charWidthDev,
  columnX,
  columnsOf,
  computeLayout,
  dragScrollTop,
  innerWidth,
  lineAtY,
  rowTopDev,
  shouldCollapse,
  visibleColumns,
  type Layout,
  type MinimapRender,
  type MinimapSize,
  type MinimapSlider,
} from "./layout";

export type { MinimapRender, MinimapSize, MinimapSlider } from "./layout";

export interface MinimapOptions {
  render: MinimapRender;
  size: MinimapSize;
  slider: MinimapSlider;
}

/**
 * How strongly code is drawn. A quiet sketch: enough to recognise the shape
 * of a file, never louder than the code beside it. Light grounds need a
 * little more ink for the same weight.
 */
const INK = { dark: 0.5, light: 0.62 } as const;

/** CSS variable on the editor root with the strip's current width. */
const MINIMAP_WIDTH_VAR = "--cm-minimap-width";

/** Character codes that draw nothing in the minimap. */
const TAB = 9;
const SPACE = 32;
const NO_BREAK_SPACE = 160;

/** Strength of the selection / cursor-line wash per theme. */
const SELECTION_ALPHA = {
  dark: { cursorLine: 0.1, selection: 0.17 },
  light: { cursorLine: 0.08, selection: 0.13 },
} as const;

/** Above this many matches the minimap stops marking search results. */
const MAX_SEARCH_MARKS = 5_000;

/** One line, column by column: palette index (0 = blank) and character. */
interface LineData {
  colors: Uint8Array;
  codes: Uint16Array;
  /** Highlighted with an older syntax tree: drawn, but refreshed when time allows. */
  stale?: boolean;
  /** Highlighted before the parser reached it: refreshed once it has. */
  partial?: boolean;
  /** One past the last inked column: painting stops there. */
  end: number;
}

/**
 * The syntax nodes that run across the start of `line` + 1 (0-based), outer
 * last, e.g. "BlockComment,Script" inside an open comment. Null when the
 * tree doesn't reach that far yet.
 */
const contextAfter = (state: EditorState, line: number) => {
  const { doc } = state;
  if (line + 1 >= doc.lines) return "";
  const pos = doc.line(line + 2).from;
  const tree = syntaxTree(state);
  if (tree.length < pos) return null;
  const names: string[] = [];
  for (
    let node: ReturnType<typeof tree.resolveInner> | null = tree.resolveInner(
      pos,
      1,
    );
    node;
    node = node.parent
  ) {
    if (node.from < pos) names.push(node.name);
  }
  return names.join();
};

/** Time per frame spent refreshing stale lines; the rest waits a frame. */
const REFRESH_BUDGET_MS = 4;
/** Extra time for lines never tokenised (the first paint of a file). */
const MISSING_EXTRA_MS = 8;
/**
 * Stale lines wait for a pause in typing: an edit that briefly opens a
 * bracket or string would otherwise recolour the rest of the file on every
 * keystroke. Their old colours are near enough meanwhile.
 */
const STALE_IDLE_MS = 300;

/** Frame timings, for measuring (read in dev tools as `__flintMinimap`). */
export const minimapStats = {
  frames: 0,
  totalMs: 0,
  maxMs: 0,
  lastMs: 0,
  rowsPainted: 0,
  reset() {
    this.frames = 0;
    this.totalMs = 0;
    this.maxMs = 0;
    this.lastMs = 0;
    this.rowsPainted = 0;
  },
};
if (typeof window !== "undefined" && process.env.NODE_ENV !== "production") {
  (
    window as unknown as { __flintMinimap: typeof minimapStats }
  ).__flintMinimap = minimapStats;
}

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));

class Minimap implements PluginValue {
  private readonly dom: HTMLDivElement;
  private readonly text: HTMLCanvasElement;
  private readonly marks: HTMLCanvasElement;
  private readonly slider: HTMLDivElement;
  private readonly readColor = colorReader();
  private readonly probe: HTMLSpanElement;

  /** Tokenised lines (0-based); entries past a change are dropped. */
  private lines: (LineData | undefined)[] = [];
  /** Highlight classes → palette index; index 1 is the default text colour. */
  private classes = new Map<string, number>([["", 1]]);
  private palette: (Rgba | undefined)[] = [];
  private markColors: Record<
    "fg" | "add" | "del" | "error" | "warning" | "info",
    Rgba
  > | null = null;
  private isDark = true;

  private image: ImageData | null = null;
  private painted: {
    scrollDev: number;
    rowDev: number;
    width: number;
    height: number;
  } | null = null;
  /** Lines [dirtyFrom, dirtyTo) (0-based) whose pixels are out of date. */
  private dirtyFrom = 0;
  private dirtyTo = Infinity;

  private layout: Layout | null = null;
  private maxScrollTop = 0;
  private frame = 0;
  private visible = true;
  private collapsed = false;
  private pending = false;
  private drag: {
    pointerId: number;
    startY: number;
    startScrollTop: number;
  } | null = null;

  private searchCache: {
    query: SearchQuery;
    doc: EditorState["doc"];
    marks: { line: number; from: number; to: number }[];
  } | null = null;

  private readonly observer: IntersectionObserver | null;
  private readonly unsubscribeTheme: () => void;

  constructor(
    private readonly view: EditorView,
    private readonly options: MinimapOptions,
  ) {
    this.dom = document.createElement("div");
    this.dom.className = "cm-minimap-gutter";
    this.dom.setAttribute("aria-hidden", "true");
    if (options.slider === "always") {
      this.dom.classList.add("cm-minimap-slider-always");
    }
    this.text = document.createElement("canvas");
    this.text.className = "cm-minimap-text";
    this.marks = document.createElement("canvas");
    this.marks.className = "cm-minimap-marks";
    this.slider = document.createElement("div");
    this.slider.className = "cm-minimap-slider";
    this.probe = document.createElement("span");
    this.probe.className = "cm-minimap-probe";
    this.dom.append(this.text, this.marks, this.slider, this.probe);
    view.scrollDOM.insertBefore(this.dom, view.contentDOM.nextSibling);
    this.publishWidth();

    this.dom.addEventListener("pointerdown", this.onPointerDown);
    this.dom.addEventListener("pointermove", this.onPointerMove);
    this.dom.addEventListener("pointerup", this.onPointerUp);
    this.dom.addEventListener("pointercancel", this.onPointerUp);
    this.dom.addEventListener("mousedown", this.onMouseDown);
    view.scrollDOM.addEventListener("scroll", this.schedule, { passive: true });
    document.addEventListener("visibilitychange", this.onVisibility);

    this.observer =
      typeof IntersectionObserver === "undefined"
        ? null
        : new IntersectionObserver((entries) => {
            const entry = entries[entries.length - 1];
            this.visible = entry?.isIntersecting ?? true;
            if (this.visible && this.pending) this.schedule();
          });
    this.observer?.observe(this.dom);

    this.unsubscribeTheme = subscribeAppliedTheme(() => {
      this.resetColors();
      this.schedule();
    });

    this.watchPixelRatio();
    this.checkWidth();
    this.schedule();
  }

  /** Repaints when the pixel ratio changes (zoom, or a move to another screen). */
  private pixelRatioQuery: MediaQueryList | null = null;
  private watchPixelRatio() {
    this.pixelRatioQuery?.removeEventListener("change", this.onPixelRatio);
    if (typeof matchMedia === "undefined") return;
    this.pixelRatioQuery = matchMedia(
      `(resolution: ${window.devicePixelRatio}dppx)`,
    );
    this.pixelRatioQuery.addEventListener("change", this.onPixelRatio, {
      once: true,
    });
  }
  private onPixelRatio = () => {
    this.invalidate();
    this.watchPixelRatio();
  };

  update(update: ViewUpdate) {
    if (update.startState.tabSize !== update.state.tabSize) {
      // Every indented line moves.
      this.lines = [];
      this.markDirty(0, Infinity);
    } else if (update.docChanged) {
      this.applyChanges(update);
    } else {
      const before = syntaxTree(update.startState);
      const after = syntaxTree(update.state);
      // Another language: every colour may change.
      if (before.type !== after.type) this.markStale(0);
      // The parser got further: lines drawn before it reached them.
      else if (before !== after) this.refreshPartial(update.state);
    }
    if (update.geometryChanged) {
      this.fontFamily = null;
      this.checkWidth();
    }
    this.schedule();
  }

  /** Lines from `from` on may be coloured differently by a newer tree. */
  private markStale(from: number) {
    for (let line = from; line < this.lines.length; line++) {
      const data = this.lines[line];
      if (data) data.stale = true;
    }
    this.markDirty(from, Infinity);
  }

  /**
   * Partial lines the tree now covers are refreshed. The others keep their
   * colours: the parser only moving on doesn't recolour finished lines, and
   * edits that do (an opened comment) are caught in `applyChanges`.
   */
  private refreshPartial(state: EditorState) {
    const { doc } = state;
    const covered = syntaxTree(state).length;
    const last = doc.lineAt(Math.min(covered, doc.length)).number - 1;
    let first = Infinity;
    for (let line = 0; line <= last && line < this.lines.length; line++) {
      const data = this.lines[line];
      if (!data?.partial) continue;
      data.stale = true;
      if (first === Infinity) first = line;
    }
    if (first < Infinity) this.markDirty(first, Infinity);
  }

  private markDirty(from: number, to: number) {
    this.dirtyFrom = Math.min(this.dirtyFrom, from);
    this.dirtyTo = Math.max(this.dirtyTo, to);
  }

  /**
   * Keeps the tokens of unchanged lines: lines before an edit stay, lines
   * after it move with the edit, and only the edited lines are dropped.
   */
  private applyChanges(update: ViewUpdate) {
    this.lastEdit = performance.now();
    let fromA = Infinity;
    let toA = -1;
    let toB = -1;
    update.changes.iterChangedRanges((a0, a1, _b0, b1) => {
      fromA = Math.min(fromA, a0);
      toA = Math.max(toA, a1);
      toB = Math.max(toB, b1);
    });
    if (fromA === Infinity) return;
    const first = update.startState.doc.lineAt(fromA).number - 1;
    const lastA = update.startState.doc.lineAt(toA).number - 1;
    const lastB = update.state.doc.lineAt(toB).number - 1;
    const inserted = lastB - first + 1;
    if (this.lines.length > first) {
      if (inserted > 20_000) this.lines.length = first;
      else
        this.lines.splice(
          first,
          lastA - first + 1,
          ...new Array<LineData | undefined>(inserted),
        );
    }
    // Same line count: only the edited lines change; otherwise every row
    // below moves.
    this.markDirty(first, lastA === lastB ? lastB + 1 : Infinity);
    const before = syntaxTree(update.startState);
    const after = syntaxTree(update.state);
    if (before === after) return;
    if (before.type !== after.type) {
      this.markStale(0);
      return;
    }
    // An edit recolours what follows it only when it changes what runs
    // across the next line break (an opened comment, string or block).
    // Typing inside a line doesn't, so the rest keeps its colours.
    const contextBefore = contextAfter(update.startState, lastA);
    const contextNow = contextAfter(update.state, lastB);
    if (contextNow === null) {
      // Not parsed that far yet: refresh what follows once it is.
      for (let line = lastB + 1; line < this.lines.length; line++) {
        const data = this.lines[line];
        if (data) data.partial = true;
      }
    } else if (contextBefore !== contextNow) {
      this.markStale(lastB + 1);
    }
    this.refreshPartial(update.state);
  }

  destroy() {
    cancelAnimationFrame(this.frame);
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.observer?.disconnect();
    this.unsubscribeTheme();
    this.pixelRatioQuery?.removeEventListener("change", this.onPixelRatio);
    this.view.scrollDOM.removeEventListener("scroll", this.schedule);
    document.removeEventListener("visibilitychange", this.onVisibility);
    this.dom.remove();
    this.view.dom.style.removeProperty(MINIMAP_WIDTH_VAR);
  }

  /**
   * Tells overlays on the scroller's right edge (the review bars) how much
   * room the strip takes: its width, or 0 while collapsed.
   */
  private publishWidth() {
    this.view.dom.style.setProperty(
      MINIMAP_WIDTH_VAR,
      `${this.collapsed ? 0 : MINIMAP.width}px`,
    );
  }

  /** The strip lies over the text's right edge: the cursor stays clear of it. */
  margin() {
    return this.collapsed ? 0 : MINIMAP.width;
  }

  /** Hides the strip when the editor is too narrow to spare the width. */
  private checkWidth() {
    this.view.requestMeasure({
      key: this,
      read: (view) => ({
        editor: view.dom.clientWidth,
        window: window.innerWidth,
      }),
      write: (width) => {
        const collapsed = shouldCollapse(width.editor, width.window);
        if (collapsed === this.collapsed) return;
        this.collapsed = collapsed;
        this.dom.classList.toggle("cm-minimap-collapsed", collapsed);
        this.publishWidth();
        if (!collapsed) this.invalidate();
      },
    });
  }

  private onVisibility = () => {
    if (!document.hidden && this.pending) this.schedule();
  };

  private schedule = () => {
    if (!this.visible || this.collapsed || document.hidden) {
      this.pending = true;
      return;
    }
    this.pending = false;
    if (this.frame) return;
    this.frame = requestAnimationFrame(this.render);
  };

  private invalidate() {
    this.painted = null;
    this.markDirty(0, Infinity);
    this.schedule();
  }

  /** The painted text's font, read from the editor; null until first needed. */
  private fontFamily: string | null = null;
  private inkCache: {
    palette: (Rgba | undefined)[];
    size: number;
    isDark: boolean;
    alphaOf: number[];
    packed: number[];
  } | null = null;

  /**
   * Per palette entry: its alpha and its packed pixel. Rebuilt only when the
   * palette is reset (theme) or grows, not every frame.
   */
  private inkTables() {
    const { palette } = this;
    const cache = this.inkCache;
    if (
      cache &&
      cache.palette === palette &&
      cache.size === palette.length &&
      cache.isDark === this.isDark
    ) {
      return cache;
    }
    const ink = this.isDark ? INK.dark : INK.light;
    const alphaOf = palette.map((color) =>
      color ? Math.round(color[3] * ink) : 0,
    );
    const packed = palette.map((color, index) =>
      color ? packPixel(color[0], color[1], color[2], alphaOf[index]) : 0,
    );
    this.inkCache = {
      palette,
      size: palette.length,
      isDark: this.isDark,
      alphaOf,
      packed,
    };
    return this.inkCache;
  }

  private resetColors() {
    this.palette = [];
    this.markColors = null;
    this.painted = null;
    this.markDirty(0, Infinity);
  }

  /* ─────────────────────────── colours ─────────────────────────── */

  private resolve(style: string, className = ""): Rgba {
    this.probe.className = `cm-minimap-probe ${className}`;
    this.probe.style.color = style;
    return this.readColor(getComputedStyle(this.probe).color);
  }

  private ensureColors() {
    const isDark = document.documentElement.classList.contains("dark");
    if (isDark !== this.isDark) {
      this.isDark = isDark;
      this.palette = [];
      this.markColors = null;
      this.painted = null;
    }
    if (!this.markColors) {
      this.markColors = {
        fg: this.resolve("var(--foreground)"),
        add: this.resolve("var(--diff-add, var(--success))"),
        del: this.resolve("var(--diff-del, var(--destructive))"),
        error: this.resolve("var(--destructive)"),
        warning: this.resolve("var(--warning)"),
        info: this.resolve("var(--muted-foreground)"),
      };
    }
    for (const [className, index] of this.classes) {
      if (this.palette[index]) continue;
      this.palette[index] = className
        ? this.resolve("", className)
        : this.resolve("var(--foreground)");
    }
  }

  private classIndex(className: string) {
    let index = this.classes.get(className);
    if (index === undefined) {
      // 255 distinct styles is far more than any highlight style defines.
      index = Math.min(255, this.classes.size + 1);
      this.classes.set(className, index);
    }
    return index;
  }

  /* ─────────────────────────── tokens ─────────────────────────── */

  /** First stale line left for the next frame (Infinity when none). */
  private staleLeft = Infinity;
  /** First stale line held back until typing pauses (Infinity when none). */
  private staleHeld = Infinity;
  private lastEdit = -Infinity;
  private idleTimer: ReturnType<typeof setTimeout> | null = null;

  /**
   * Stale lines while the frame's budget lasts; missing lines get a longer
   * budget (a blank row for a frame is worse than an old colour). What is
   * left over is done next frame.
   */
  private needsTokens(line: number, deadline: number) {
    const data = this.lines[line];
    if (data && !data.stale) return false;
    const now = performance.now();
    if (data && now - this.lastEdit < STALE_IDLE_MS) {
      this.staleHeld = Math.min(this.staleHeld, line);
      return false;
    }
    const limit = data ? deadline : deadline + MISSING_EXTRA_MS;
    if (now < limit) return true;
    this.staleLeft = Math.min(this.staleLeft, line);
    return false;
  }

  /** Tokenises the given lines (ascending), in runs of consecutive lines. */
  private tokenizeLines(
    state: EditorState,
    allLines: number[],
    deadline: number,
  ) {
    // Most lines are ready; only missing and stale ones cost a pass.
    const lines = allLines.filter((line) => {
      const data = this.lines[line];
      return !data || data.stale;
    });
    let i = 0;
    while (i < lines.length) {
      let j = i;
      while (j + 1 < lines.length && lines[j + 1] === lines[j] + 1) j++;
      this.tokenize(state, lines[i], lines[j] + 1, deadline);
      i = j + 1;
    }
  }

  /** Fills `this.lines` for lines [from, to) that are missing. */
  private tokenize(
    state: EditorState,
    from: number,
    to: number,
    deadline: number,
  ) {
    const { doc } = state;
    const maxColumns = visibleColumns(this.options.render);
    const tree = syntaxTree(state);
    const highlighter: Highlighter = {
      style: (tags) => highlightingFor(state, tags),
    };
    let line = from;
    while (line < to) {
      // A run of missing or stale lines, highlighted in one pass.
      const start = line;
      const pending: { from: number; to: number; columns: number[] }[] = [];
      while (line < to && this.needsTokens(line, deadline)) {
        const info = doc.line(line + 1);
        const columns = columnsOf(info.text, state.tabSize, maxColumns);
        const data: LineData = {
          colors: new Uint8Array(maxColumns),
          codes: new Uint16Array(maxColumns),
          partial: tree.length < info.to,
          end: 0,
        };
        for (let i = 0; i < columns.length; i++) {
          const code = info.text.charCodeAt(i);
          if (code === SPACE || code === TAB || code === NO_BREAK_SPACE)
            continue;
          data.colors[columns[i]] = 1;
          data.codes[columns[i]] = code;
          data.end = columns[i] + 1;
        }
        this.lines[line] = data;
        pending.push({ from: info.from, to: info.to, columns });
        line++;
      }
      if (pending.length === 0) {
        line++;
        continue;
      }
      let cursor = 0;
      const rangeFrom = pending[0].from;
      const rangeTo = pending[pending.length - 1].to;
      highlightTree(
        tree,
        highlighter,
        (styleFrom, styleTo, className) => {
          const index = this.classIndex(className);
          let pos = styleFrom;
          while (pos < styleTo && cursor < pending.length) {
            const entry = pending[cursor];
            if (pos > entry.to) {
              cursor++;
              continue;
            }
            if (pos < entry.from) pos = entry.from;
            const end = Math.min(styleTo, entry.to);
            const data = this.lines[start + cursor]!;
            const limit = Math.min(end - entry.from, entry.columns.length);
            for (let offset = pos - entry.from; offset < limit; offset++) {
              const column = entry.columns[offset];
              if (data.colors[column]) data.colors[column] = index;
            }
            if (styleTo <= entry.to) break;
            pos = entry.to + 1;
            cursor++;
          }
        },
        rangeFrom,
        rangeTo,
      );
    }
  }

  /* ─────────────────────────── frame ─────────────────────────── */

  private render = () => {
    this.frame = 0;
    if (!this.visible || this.collapsed || document.hidden) {
      this.pending = true;
      return;
    }
    const started = performance.now();
    const { view } = this;
    const { scrollDOM } = view;
    const paneHeight = scrollDOM.clientHeight;
    if (paneHeight <= 0) {
      this.pending = true;
      return;
    }
    const { doc } = view.state;
    const dpr = window.devicePixelRatio || 1;
    const { scrollTop, scrollHeight } = scrollDOM;
    this.maxScrollTop = Math.max(0, scrollHeight - paneHeight);

    const paddingTop = view.documentPadding.top;
    const topLine = this.fractionalLine(scrollTop - paddingTop);
    const bottomLine = this.fractionalLine(scrollTop - paddingTop + paneHeight);
    const layout = computeLayout({
      lines: doc.lines,
      paneHeight,
      topLine,
      visibleLines: Math.max(1, bottomLine - topLine),
      scrollTop,
      maxScrollTop: this.maxScrollTop,
      size: this.options.size,
      dpr,
    });
    this.layout = layout;

    this.dom.style.height = `${paneHeight}px`;
    this.ensureColors();
    const rows = this.paintText(layout, paneHeight, dpr);
    this.paintMarks(layout, paneHeight, dpr);
    if (this.staleLeft < Infinity) {
      // Out of time: the rest of the stale lines refresh next frame.
      this.markDirty(this.staleLeft, Infinity);
      this.staleLeft = Infinity;
      this.schedule();
    }
    if (this.staleHeld < Infinity) {
      // Typing: refresh them once it pauses.
      const from = this.staleHeld;
      this.staleHeld = Infinity;
      if (this.idleTimer) clearTimeout(this.idleTimer);
      this.idleTimer = setTimeout(
        () => {
          this.idleTimer = null;
          this.markDirty(from, Infinity);
          this.schedule();
        },
        Math.max(0, STALE_IDLE_MS - (performance.now() - this.lastEdit)) + 16,
      );
    }

    const canScroll = this.maxScrollTop > 0;
    this.slider.style.display = canScroll ? "" : "none";
    this.slider.style.height = `${layout.sliderHeight}px`;
    this.slider.style.transform = `translateY(${layout.sliderTop}px)`;

    const elapsed = performance.now() - started;
    minimapStats.frames++;
    minimapStats.totalMs += elapsed;
    minimapStats.lastMs = elapsed;
    minimapStats.maxMs = Math.max(minimapStats.maxMs, elapsed);
    minimapStats.rowsPainted += rows;
  };

  /** The document line (0-based, fractional) at a document-relative height. */
  private fractionalLine(height: number) {
    const { view } = this;
    const { doc } = view.state;
    if (height <= 0) return 0;
    if (height >= view.contentHeight - view.documentPadding.top)
      return doc.lines;
    const block = view.lineBlockAtHeight(height);
    const first = doc.lineAt(block.from).number - 1;
    const last = doc.lineAt(block.to).number - 1;
    const within =
      block.height > 0 ? clamp((height - block.top) / block.height, 0, 1) : 0;
    return first + within * (last - first + 1);
  }

  /**
   * Paints code into the persistent pixel buffer. Only rows that changed are
   * drawn: a scroll shifts the buffer and draws the rows it uncovers, and an
   * edit redraws from the first changed line down.
   */
  private paintText(layout: Layout, paneHeight: number, dpr: number) {
    const width = Math.max(1, Math.round(innerWidth() * dpr));
    const height = Math.max(1, Math.round(paneHeight * dpr));
    const context = this.text.getContext("2d");
    if (!context) return 0;

    let full =
      !this.painted ||
      !this.image ||
      this.painted.width !== width ||
      this.painted.height !== height ||
      this.painted.rowDev !== layout.rowDev;
    if (full) {
      this.text.width = width;
      this.text.height = height;
      this.text.style.width = `${width / dpr}px`;
      this.text.style.height = `${height / dpr}px`;
      if (
        !this.image ||
        this.image.width !== width ||
        this.image.height !== height
      ) {
        this.image = context.createImageData(width, height);
      }
    }
    const image = this.image!;
    const { data } = image;
    const stride = width * 4;
    const ranges: [number, number][] = [];
    let shifted = false;

    if (!full) {
      const delta = layout.scrollDev - this.painted!.scrollDev;
      if (Math.abs(delta) >= height) {
        full = true;
      } else if (delta > 0) {
        data.copyWithin(0, delta * stride);
        ranges.push([height - delta, height]);
        shifted = true;
      } else if (delta < 0) {
        data.copyWithin(-delta * stride, 0, (height + delta) * stride);
        ranges.push([0, -delta]);
        shifted = true;
      }
      if (this.dirtyFrom < Infinity) {
        const top = clamp(rowTopDev(this.dirtyFrom, layout), 0, height);
        const bottom =
          this.dirtyTo === Infinity
            ? height
            : clamp(
                Math.ceil(this.dirtyTo * layout.rowDev) - layout.scrollDev,
                0,
                height,
              );
        if (top < bottom) ranges.push([top, bottom]);
      }
    }
    if (full) ranges.splice(0, ranges.length, [0, height]);
    this.dirtyFrom = Infinity;
    this.dirtyTo = -1;

    // The lines each range shows. When lines are thinner than a device pixel
    // (fit mode on a long file), one line per pixel row is sampled.
    const docLines = this.view.state.doc.lines;
    const work = ranges.map(([y0, y1]) => {
      const lines: number[] = [];
      if (layout.rowDev >= 1) {
        const first = clamp(
          Math.floor((y0 + layout.scrollDev) / layout.rowDev),
          0,
          docLines,
        );
        const end = clamp(
          Math.ceil((y1 + layout.scrollDev) / layout.rowDev),
          0,
          docLines,
        );
        for (let line = first; line < end; line++) lines.push(line);
      } else {
        let previous = -1;
        for (let y = y0; y < y1; y++) {
          const line = Math.floor((y + layout.scrollDev) / layout.rowDev);
          if (line >= docLines) break;
          if (line !== previous) lines.push(line);
          previous = line;
        }
      }
      return { y0, y1, lines };
    });
    const deadline = performance.now() + REFRESH_BUDGET_MS;
    for (const { lines } of work) {
      this.tokenizeLines(this.view.state, lines, deadline);
    }
    this.ensureColors();

    const render = this.options.render;
    const block = Math.max(1, Math.floor(blockHeightDev(layout.rowDev)));
    const cell = charWidthDev(render, dpr);
    const columns = visibleColumns(render);
    // Read the font once per repaint of everything, not once per frame.
    if (full || this.fontFamily === null) {
      this.fontFamily = getComputedStyle(this.view.scrollDOM).fontFamily;
    }
    const atlas =
      render === "text" ? glyphAtlas(this.fontFamily, cell, block) : null;
    const { alphaOf, packed } = this.inkTables();
    let painted = 0;
    // Blocks write whole words; the glyph atlas writes bytes into `data`.
    const pixels = atlas
      ? null
      : new Uint32Array(data.buffer, data.byteOffset, width * height);

    for (const { y0, y1, lines } of work) {
      data.fill(0, y0 * stride, y1 * stride);
      for (const line of lines) {
        const lineData = this.lines[line];
        if (!lineData) continue;
        const top = rowTopDev(line, layout);
        painted++;
        const end = Math.min(lineData.end, columns);
        if (pixels) {
          // Blocks: whole words per pixel, only up to the line's last ink.
          const rowFrom = Math.max(top, y0);
          const rowTo = Math.min(top + block, y1);
          for (let y = rowFrom; y < rowTo; y++) {
            const base = y * width;
            for (let column = 0; column < end; column++) {
              const pixel = packed[lineData.colors[column]];
              if (!pixel) continue;
              const alpha = (pixel >>> alphaShift) & 0xff;
              const x0 = columnX(column, render, dpr);
              const x1 = Math.min(x0 + cell, width);
              for (let x = x0; x < x1; x++) {
                const at = base + x;
                if (((pixels[at] >>> alphaShift) & 0xff) >= alpha) continue;
                pixels[at] = pixel;
              }
            }
          }
          continue;
        }
        for (let column = 0; column < end; column++) {
          const index = lineData.colors[column];
          if (!index) continue;
          const color = this.palette[index];
          if (!color) continue;
          const alpha = alphaOf[index];
          const x0 = columnX(column, render, dpr);
          const glyph = atlas?.get(lineData.codes[column]);
          for (let dy = 0; dy < block; dy++) {
            const y = top + dy;
            if (y < y0 || y >= y1) continue;
            for (let dx = 0; dx < cell; dx++) {
              const x = x0 + dx;
              if (x >= width) break;
              const a = glyph
                ? Math.round(alpha * glyph[dy * cell + dx])
                : alpha;
              const offset = y * stride + x * 4;
              if (data[offset + 3] >= a) continue;
              data[offset] = color[0];
              data[offset + 1] = color[1];
              data[offset + 2] = color[2];
              data[offset + 3] = a;
            }
          }
        }
      }
    }

    if (full || shifted) {
      context.putImageData(image, 0, 0);
    } else {
      for (const [y0, y1] of ranges) {
        if (y1 > y0) context.putImageData(image, 0, 0, 0, y0, width, y1 - y0);
      }
    }
    this.painted = {
      scrollDev: layout.scrollDev,
      rowDev: layout.rowDev,
      width,
      height,
    };
    return painted;
  }

  /** Selection, current line, search matches, diagnostics and review hunks. */
  private paintMarks(layout: Layout, paneHeight: number, dpr: number) {
    const stripWidth = MINIMAP.width - MINIMAP.border;
    const width = Math.round(stripWidth * dpr);
    const height = Math.round(paneHeight * dpr);
    if (this.marks.width !== width || this.marks.height !== height) {
      this.marks.width = width;
      this.marks.height = height;
      this.marks.style.width = `${stripWidth}px`;
      this.marks.style.height = `${paneHeight}px`;
    }
    const context = this.marks.getContext("2d");
    if (!context || !this.markColors) return;
    context.setTransform(dpr, 0, 0, dpr, 0, 0);
    context.clearRect(0, 0, stripWidth, paneHeight);

    const { state } = this.view;
    const { doc } = state;
    const colors = this.markColors;
    const row = layout.rowHeight;
    const minRow = Math.max(row, 1 / dpr);
    const yOf = (line: number) => line * row - layout.scroll;
    const inView = (fromLine: number, toLine: number) =>
      toLine >= layout.firstLine && fromLine < layout.endLine;
    const charWidth = MINIMAP.charWidth[this.options.render];
    const textLeft = MINIMAP.paddingLeft;
    const lineOf = (pos: number) => doc.lineAt(pos).number - 1;

    // Selections, and the cursor line when nothing is selected.
    const washes = this.isDark ? SELECTION_ALPHA.dark : SELECTION_ALPHA.light;
    for (const range of state.selection.ranges) {
      const from = lineOf(range.from);
      const to = lineOf(range.to);
      if (!inView(from, to)) continue;
      context.fillStyle = css(
        colors.fg,
        range.empty ? washes.cursorLine : washes.selection,
      );
      context.fillRect(
        0,
        yOf(from),
        stripWidth,
        Math.max(minRow, (to - from + 1) * row),
      );
    }

    // Pending review hunks: a diff-coloured edge, as in the gutter.
    for (const mark of reviewLineMarks(state)) {
      const first = mark.line - 1;
      if (mark.added > 0 && inView(first, first + mark.added)) {
        const y = yOf(first);
        const h = Math.max(minRow, mark.added * row);
        context.fillStyle = css(colors.add, 0.14);
        context.fillRect(0, y, stripWidth, h);
        context.fillStyle = css(colors.add, 0.9);
        context.fillRect(0, y, 2, h);
      }
      if (mark.removed > 0 && inView(first - 1, first)) {
        context.fillStyle = css(colors.del, 0.9);
        context.fillRect(0, yOf(first) - 1, mark.added > 0 ? 2 : 4, 2);
      }
    }

    // Search matches, while the search panel is open.
    if (searchPanelOpen(state)) {
      const query = getSearchQuery(state);
      if (query.valid && query.search) {
        if (
          !this.searchCache ||
          !this.searchCache.query.eq(query) ||
          this.searchCache.doc !== doc
        ) {
          const marks: { line: number; from: number; to: number }[] = [];
          const cursor = query.getCursor(state);
          for (let next = cursor.next(); !next.done; next = cursor.next()) {
            if (marks.length >= MAX_SEARCH_MARKS) break;
            const line = doc.lineAt(next.value.from);
            marks.push({
              line: line.number - 1,
              from: next.value.from - line.from,
              to: Math.min(next.value.to, line.to) - line.from,
            });
          }
          this.searchCache = { query, doc, marks };
        }
        context.fillStyle = css(colors.fg, 0.8);
        for (const mark of this.searchCache.marks) {
          if (!inView(mark.line, mark.line)) continue;
          const y = yOf(mark.line);
          const x = textLeft + mark.from * charWidth;
          const w = Math.max(1, (mark.to - mark.from) * charWidth);
          context.fillRect(
            x,
            y,
            Math.min(w, stripWidth - x),
            Math.max(minRow, row * 0.75),
          );
          context.fillRect(stripWidth - 2, y, 2, Math.max(1, row));
        }
      }
    } else {
      this.searchCache = null;
    }

    // Diagnostics: tiny ticks on the right edge.
    forEachDiagnostic(state, (diagnostic, from, to) => {
      const first = lineOf(from);
      const last = lineOf(Math.max(from, to));
      if (!inView(first, last)) return;
      let color = colors.info;
      if (diagnostic.severity === "error") color = colors.error;
      else if (diagnostic.severity === "warning") color = colors.warning;
      context.fillStyle = css(color, 0.95);
      context.fillRect(
        stripWidth - 3,
        yOf(first),
        3,
        Math.max(2, (last - first + 1) * row),
      );
    });
  }

  /* ─────────────────────────── pointer ─────────────────────────── */

  /** Keeps CodeMirror from treating presses on the minimap as text clicks. */
  private onMouseDown = (event: MouseEvent) => {
    event.stopPropagation();
    if (event.button === 0) event.preventDefault();
  };

  private onPointerDown = (event: PointerEvent) => {
    if (event.button !== 0 || !this.layout) return;
    event.preventDefault();
    event.stopPropagation();
    const { view } = this;
    const { scrollDOM } = view;
    const y = event.clientY - this.dom.getBoundingClientRect().top;
    const layout = this.layout;
    const onSlider =
      y >= layout.sliderTop && y <= layout.sliderTop + layout.sliderHeight;
    if (!onSlider) {
      // Jump: centre the clicked line, then keep dragging from there.
      const line = lineAtY(y, layout, view.state.doc.lines);
      const block = view.lineBlockAt(view.state.doc.line(line + 1).from);
      scrollDOM.scrollTop = clamp(
        block.top +
          view.documentPadding.top +
          block.height / 2 -
          scrollDOM.clientHeight / 2,
        0,
        this.maxScrollTop,
      );
    }
    this.drag = {
      pointerId: event.pointerId,
      startY: event.clientY,
      startScrollTop: scrollDOM.scrollTop,
    };
    this.dom.setPointerCapture(event.pointerId);
    this.dom.classList.add("cm-minimap-dragging");
  };

  private onPointerMove = (event: PointerEvent) => {
    const { drag, layout } = this;
    if (!drag || !layout || event.pointerId !== drag.pointerId) return;
    this.view.scrollDOM.scrollTop = dragScrollTop(
      drag.startScrollTop,
      event.clientY - drag.startY,
      layout,
      this.maxScrollTop,
    );
  };

  private onPointerUp = (event: PointerEvent) => {
    if (!this.drag || event.pointerId !== this.drag.pointerId) return;
    this.drag = null;
    if (this.dom.hasPointerCapture(event.pointerId)) {
      this.dom.releasePointerCapture(event.pointerId);
    }
    this.dom.classList.remove("cm-minimap-dragging");
  };
}

const minimapTheme = EditorView.baseTheme({
  ".cm-minimap-gutter": {
    position: "sticky",
    top: "0",
    right: "0",
    zIndex: "201",
    flexShrink: "0",
    boxSizing: "border-box",
    width: `${MINIMAP.width}px`,
    borderLeft: `${MINIMAP.border}px solid var(--border)`,
    backgroundColor: "var(--background)",
    overflow: "hidden",
    cursor: "default",
    userSelect: "none",
    touchAction: "none",
  },
  ".cm-minimap-collapsed": { display: "none" },
  ".cm-minimap-text": {
    position: "absolute",
    top: "0",
    left: `${MINIMAP.paddingLeft}px`,
    pointerEvents: "none",
  },
  ".cm-minimap-marks": {
    position: "absolute",
    top: "0",
    left: "0",
    pointerEvents: "none",
  },
  ".cm-minimap-slider": {
    position: "absolute",
    top: "0",
    left: "0",
    right: "0",
    backgroundColor: "color-mix(in oklab, var(--foreground) 7%, transparent)",
    opacity: "0",
    transition:
      "opacity var(--duration-fast, 120ms) var(--ease-out, ease-out), background-color var(--duration-fast, 120ms)",
    willChange: "transform",
  },
  ".cm-minimap-gutter:hover .cm-minimap-slider, .cm-minimap-slider-always .cm-minimap-slider":
    { opacity: "1" },
  ".cm-minimap-slider:hover": {
    backgroundColor: "color-mix(in oklab, var(--foreground) 11%, transparent)",
  },
  ".cm-minimap-dragging .cm-minimap-slider, .cm-minimap-dragging .cm-minimap-slider:hover":
    {
      opacity: "1",
      backgroundColor:
        "color-mix(in oklab, var(--foreground) 15%, transparent)",
    },
  ".cm-minimap-probe": {
    position: "absolute",
    visibility: "hidden",
    pointerEvents: "none",
  },
  "@media (prefers-reduced-motion: reduce)": {
    ".cm-minimap-slider": { transition: "none" },
  },
});

/**
 * A VS Code style minimap: the file drawn as a quiet per-character sketch on
 * a canvas at device resolution, with a viewport slider and marks for the
 * selection, search matches, diagnostics and pending review hunks.
 */
export const miniMap = (options: MinimapOptions): Extension => [
  minimapTheme,
  ViewPlugin.define((view) => new Minimap(view, options), {
    provide: (self) =>
      EditorView.scrollMargins.of((view) => ({
        right: view.plugin(self)?.margin() ?? 0,
      })),
  }),
];
