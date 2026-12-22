import {
  Compartment,
  RangeSet,
  RangeSetBuilder,
  StateEffect,
  StateField,
  Transaction,
  type Text,
} from "@codemirror/state";
import { EditorView, gutter, GutterMarker } from "@codemirror/view";

/** Who wrote a run of lines, as the gutter shows it. */
export interface BlameLabel {
  lines: number;
  name: string;
  /** "3d"; empty when it isn't known. */
  when: string;
  /** The tooltip. */
  title: string;
  byAgent: boolean;
}

/** The labels of the text now in the editor. */
export const setBlame = StateEffect.define<BlameLabel[]>();

class BlameMarker extends GutterMarker {
  constructor(
    readonly label: Omit<BlameLabel, "lines">,
    /** Later lines of a run stay empty; the first one speaks for them. */
    readonly first: boolean,
  ) {
    super();
  }
  eq(other: BlameMarker) {
    return (
      this.first === other.first &&
      this.label.title === other.label.title &&
      this.label.name === other.label.name &&
      this.label.when === other.label.when
    );
  }
  toDOM() {
    const { name, when, title, byAgent } = this.label;
    const cell = document.createElement("span");
    cell.className = `cm-blame${byAgent ? " cm-blame-agent" : ""}`;
    cell.title = title;
    if (!this.first) return cell;
    const who = document.createElement("span");
    who.className = "cm-blame-name";
    who.textContent = name;
    const at = document.createElement("span");
    at.className = "cm-blame-when";
    at.textContent = when;
    cell.append(who, at);
    return cell;
  }
}

const YOU_NOW = {
  name: "You",
  when: "now",
  title: "You, just now",
  byAgent: false,
};

const markersFor = (doc: Text, labels: BlameLabel[]) => {
  const builder = new RangeSetBuilder<GutterMarker>();
  let line = 1;
  for (const { lines, ...label } of labels) {
    for (let i = 0; i < lines && line <= doc.lines; i++, line++) {
      const { from } = doc.line(line);
      builder.add(from, from, new BlameMarker(label, i === 0));
    }
  }
  return builder.finish();
};

type Blame = RangeSet<GutterMarker> | null;

const field = StateField.define<Blame>({
  create: () => null,
  update(blame, tr) {
    let next = blame;
    if (next && tr.docChanged) {
      const own = !tr.annotation(Transaction.remote);
      const touched = new Map<number, BlameMarker>();
      const { doc } = tr.state;
      next = next.map(tr.changes);
      tr.changes.iterChangedRanges((_fromA, _toA, fromB, toB) => {
        const first = doc.lineAt(fromB).number;
        const last = doc.lineAt(toB).number;
        for (let line = first; line <= last; line++) {
          const { from } = doc.line(line);
          touched.set(from, new BlameMarker(YOU_NOW, line === first));
        }
      });
      // Also drops the markers of joined lines, which now sit mid-line.
      next = next.update({
        filter: (from) => !touched.has(from) && doc.lineAt(from).from === from,
        // Whose remote edits are is only known once the server is asked.
        add: own
          ? [...touched].map(([from, marker]) => marker.range(from))
          : [],
        sort: true,
      });
    }
    for (const effect of tr.effects) {
      if (effect.is(setBlame)) {
        next = markersFor(tr.state.doc, effect.value);
      }
    }
    return next;
  },
});

const column = gutter({
  class: "cm-blame-gutter",
  markers: (view) => view.state.field(field, false) ?? RangeSet.empty,
  // Holds the width while the answer loads, so the code doesn't jump.
  initialSpacer: () =>
    new BlameMarker({ name: "", when: "", title: "", byAgent: false }, true),
});

const theme = EditorView.baseTheme({
  ".cm-blame": {
    display: "flex",
    alignItems: "baseline",
    gap: "6px",
    width: "17ch",
    height: "100%",
    paddingInline: "12px 4px",
    fontFamily: "var(--font-sans)",
    fontSize: "11px",
    color: "var(--muted-foreground)",
  },
  ".cm-blame-name": {
    flex: "1",
    minWidth: "0",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  ".cm-blame-agent .cm-blame-name": { color: "var(--ai)" },
  ".cm-blame-when": {
    flexShrink: "0",
    fontVariantNumeric: "tabular-nums",
  },
  "@media (max-width: 767px)": {
    ".cm-blame": { width: "9ch", paddingInlineStart: "8px" },
    ".cm-blame-when": { display: "none" },
  },
});

/** Holds the column while it is on; `useBlame` switches and fills it. */
export const blameCompartment = new Compartment();

/** A column saying who last changed each line. */
export const blameColumn = [field, column, theme];
