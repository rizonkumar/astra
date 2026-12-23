import {
  ChangeSet,
  Compartment,
  MapMode,
  RangeSet,
  RangeSetBuilder,
  StateEffect,
  StateField,
  Text,
} from "@codemirror/state";
import { EditorView, gutter, GutterMarker } from "@codemirror/view";

import {
  readRanges,
  type CoveredLines,
} from "@/features/test-runner/lib/coverage";
import { textChanges } from "@/lib/merge";

/** The lines a test run covered and the text it measured. */
export interface MeasuredText extends CoveredLines {
  /** With \n line breaks. */
  text: string;
}

export const setCoverage = StateEffect.define<MeasuredText>();

export type LineMark = "covered" | "partial" | "missed";

const TITLES: Record<LineMark, string> = {
  covered: "Covered by tests",
  partial: "Partly covered: some of this line never ran",
  missed: "Not covered: no test runs this line",
};
const STALE = " (measured before this file was edited)";

export class CoverageMarker extends GutterMarker {
  /** Text put in at a line's start pushes its mark along with the line. */
  startSide = 1;
  endSide = 1;
  /** A removed line takes its mark along, not leaving it to the next one. */
  mapMode = MapMode.TrackAfter;
  constructor(
    readonly mark: LineMark,
    readonly stale: boolean,
  ) {
    super();
  }
  eq(other: CoverageMarker) {
    return this.mark === other.mark && this.stale === other.stale;
  }
  toDOM() {
    const cell = document.createElement("span");
    // A dot, a half-filled dot and a cross: told apart without colour.
    cell.className = `cm-coverage cm-coverage-${this.mark}${this.stale ? " cm-coverage-stale" : ""}`;
    cell.title = TITLES[this.mark] + (this.stale ? STALE : "");
    return cell;
  }
}

type Marks = RangeSet<GutterMarker>;

interface Coverage {
  /** What was measured, to know it when an edit is undone. */
  measured: Text;
  lines: CoveredLines;
  marks: Marks;
  stale: boolean;
}

const freshMarks = (doc: Text, lines: CoveredLines): Marks => {
  const byLine = (["covered", "partial", "missed"] as const)
    .flatMap((mark) =>
      readRanges(lines[mark]).map(([from, to]) => ({ mark, from, to })),
    )
    .sort((a, b) => a.from - b.from);
  const builder = new RangeSetBuilder<GutterMarker>();
  for (const { mark, from, to } of byLine) {
    const marker = new CoverageMarker(mark, false);
    for (let line = from; line <= to && line <= doc.lines; line++) {
      const at = doc.line(line).from;
      builder.add(at, at, marker);
    }
  }
  return builder.finish();
};

/**
 * Nobody measured a line whose text changed, so it loses its mark. The
 * others move along, also when lines come or go right next to them.
 */
const mapMarks = (
  marks: Marks,
  changes: ChangeSet,
  before: Text,
  doc: Text,
): Marks => {
  const changed = new Set<number>();
  const back = changes.invertedDesc;
  changes.iterChangedRanges((_fromA, _toA, fromB, toB) => {
    const last = doc.lineAt(toB).number;
    for (let number = doc.lineAt(fromB).number; number <= last; number++) {
      const line = doc.line(number);
      const old = before.lineAt(back.mapPos(line.from, 1));
      if (old.text !== line.text) changed.add(line.from);
    }
  });
  return marks.map(changes).update({
    filter: (from) => !changed.has(from) && doc.lineAt(from).from === from,
  });
};

const STALE_MARKERS = {
  covered: new CoverageMarker("covered", true),
  partial: new CoverageMarker("partial", true),
  missed: new CoverageMarker("missed", true),
};

const asStale = (marks: Marks): Marks => {
  const builder = new RangeSetBuilder<GutterMarker>();
  for (const cursor = marks.iter(); cursor.value; cursor.next()) {
    const { mark } = cursor.value as CoverageMarker;
    builder.add(cursor.from, cursor.to, STALE_MARKERS[mark]);
  }
  return builder.finish();
};

const sameText = (a: Text, b: Text) => a.length === b.length && a.eq(b);

/** Exported for its tests. */
export const coverageField = StateField.define<Coverage | null>({
  create: () => null,
  update(coverage, tr) {
    let next = coverage;
    if (next && tr.docChanged) {
      const { measured, lines, stale } = next;
      const { doc } = tr.state;
      if (sameText(doc, measured)) {
        next = { ...next, marks: freshMarks(doc, lines), stale: false };
      } else {
        const marks = mapMarks(next.marks, tr.changes, tr.startState.doc, doc);
        next = { ...next, marks: stale ? marks : asStale(marks), stale: true };
      }
    }
    for (const effect of tr.effects) {
      if (!effect.is(setCoverage)) continue;
      const { text, ...lines } = effect.value;
      const { doc } = tr.state;
      const measured = Text.of(text.split("\n"));
      const marks = freshMarks(measured, lines);
      if (sameText(doc, measured)) {
        next = { measured, lines, marks, stale: false };
        continue;
      }
      // Edited since the run: the marks follow the lines that stayed.
      const changes = ChangeSet.of(
        textChanges(text, doc.toString()),
        measured.length,
      );
      next = {
        measured,
        lines,
        marks: asStale(mapMarks(marks, changes, measured, doc)),
        stale: true,
      };
    }
    return next;
  },
});

const column = gutter({
  class: "cm-coverage-gutter",
  markers: (view) =>
    view.state.field(coverageField, false)?.marks ?? RangeSet.empty,
  initialSpacer: () => STALE_MARKERS.covered,
});

const theme = EditorView.baseTheme({
  ".cm-coverage": {
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    width: "14px",
    height: "100%",
    maxHeight: "1lh",
    marginInlineStart: "4px",
    cursor: "default",
  },
  ".cm-coverage-covered::before, .cm-coverage-partial::before": {
    content: "''",
    boxSizing: "border-box",
    width: "6px",
    height: "6px",
    borderRadius: "50%",
    border: "1px solid currentColor",
  },
  ".cm-coverage-covered": { color: "var(--muted-foreground)" },
  ".cm-coverage-covered::before": { backgroundColor: "currentColor" },
  ".cm-coverage-partial": { color: "var(--warning)" },
  ".cm-coverage-partial::before": {
    width: "8px",
    height: "8px",
    backgroundImage: "linear-gradient(90deg, currentColor 50%, transparent 0)",
  },
  ".cm-coverage-missed": { color: "var(--destructive)" },
  // Sized here and not on the cell, whose 1lh has to stay the line's height.
  ".cm-coverage-missed::before": {
    content: "'×'",
    fontFamily: "var(--font-sans)",
    fontSize: "14px",
    lineHeight: "1",
  },
  // Smaller as well as fainter: out of date without relying on colour.
  ".cm-coverage-stale": { color: "var(--faint-foreground)" },
  ".cm-coverage-stale::before": { transform: "scale(0.65)" },
  ".cm-coverage-missed.cm-coverage-stale::before": {
    transform: "scale(0.8)",
  },
});

/** Holds the column while there is something to show in it. */
export const coverageCompartment = new Compartment();

/** A narrow column marking which lines the tests ran. */
export const coverageColumn = [coverageField, column, theme];
