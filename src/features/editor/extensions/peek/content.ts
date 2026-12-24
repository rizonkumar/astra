/** One place to look at. */
export interface PeekPlace {
  path: string;
  /** 1-based. */
  line: number;
  /** 0-based. */
  column: number;
  length: number;
  lineText: string;
  /** Library code: it can be read here but has no file to open. */
  external: boolean;
}

/** What a peek panel shows. */
export interface PeekContent {
  kind: "definition" | "references";
  /** The name that was looked up; empty when it isn't one. */
  symbol: string;
  /** Where it was looked up in the editor; the panel opens under this line. */
  position: number;
  places: PeekPlace[];
  /** The place shown first. */
  selected: number;
  /** A file's text as it is now, or null when it can't be read. */
  read: (place: PeekPlace) => Promise<string | null>;
  open: (place: PeekPlace) => void;
}

/** The place to show first: the next one after the cursor, not the cursor's own. */
export const firstPlace = (
  places: readonly PeekPlace[],
  path: string,
  line: number,
) => {
  const next = places.findIndex(
    (place) => place.path === path && place.line > line,
  );
  if (next !== -1) return next;
  const elsewhere = places.findIndex(
    (place) => place.path !== path || place.line !== line,
  );
  return Math.max(0, elsewhere);
};

/** Places under their files, in the order they came; indexes into `places`. */
export const byFile = (places: readonly PeekPlace[]) => {
  const files = new Map<string, number[]>();
  places.forEach(({ path }, index) => {
    const known = files.get(path);
    if (known) known.push(index);
    else files.set(path, [index]);
  });
  return [...files];
};
