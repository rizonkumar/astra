/** Where the cursor was: a file as one copy of the project has it, and a line. */
export interface Place {
  fileId: string;
  /** The branch whose copy it was; null for main's. */
  branchId: string | null;
  /** 1-based. */
  line: number;
  /** 0-based. */
  column: number;
}

/** The places visited, oldest first, and which one the cursor is at. */
export interface PlaceHistory {
  places: readonly Place[];
  index: number;
}

export const NO_PLACES: PlaceHistory = { places: [], index: -1 };

const MAX_PLACES = 50;
/** A move within this many lines is reading on, not going somewhere. */
const NEARBY = 10;

const sameFile = (a: Place, b: Place) =>
  a.fileId === b.fileId && a.branchId === b.branchId;

const isNear = (a: Place, b: Place) =>
  sameFile(a, b) && Math.abs(a.line - b.line) <= NEARBY;

/**
 * The cursor is at `place`. Close to the current one it only moves that one
 * along; further away it is a new place, and the ones ahead are forgotten.
 */
export const visitPlace = (
  history: PlaceHistory,
  place: Place,
): PlaceHistory => {
  const { places, index } = history;
  const current = places[index];
  if (current && isNear(current, place)) {
    if (current.line === place.line && current.column === place.column)
      return history;
    return { places: places.with(index, place), index };
  }
  const kept = [...places.slice(0, index + 1), place].slice(-MAX_PLACES);
  return { places: kept, index: kept.length - 1 };
};

/** The nearest place back (-1) or ahead (1) that can be shown, or null. */
export const stepPlace = (
  { places, index }: PlaceHistory,
  direction: 1 | -1,
  canShow: (place: Place) => boolean = () => true,
): number | null => {
  const current = places[index];
  for (let at = index + direction; places[at]; at += direction) {
    // Two places can come to lie together once what was between them is gone.
    if (canShow(places[at]) && !(current && isNear(current, places[at])))
      return at;
  }
  return null;
};

/** Follows an edit of a file: `lineOf` gives a line's number after it. */
export const movePlaces = (
  history: PlaceHistory,
  file: Pick<Place, "fileId" | "branchId">,
  lineOf: (line: number) => number,
): PlaceHistory => {
  let moved = false;
  const places = history.places.map((place) => {
    if (place.fileId !== file.fileId || place.branchId !== file.branchId)
      return place;
    const line = lineOf(place.line);
    if (line === place.line) return place;
    moved = true;
    return { ...place, line };
  });
  return moved ? { ...history, places } : history;
};

/** Without the places in a deleted file. */
export const dropPlaces = (
  { places, index }: PlaceHistory,
  fileId: string,
): PlaceHistory => {
  const kept = places.filter((place) => place.fileId !== fileId);
  const before = places
    .slice(0, index + 1)
    .filter((place) => place.fileId !== fileId).length;
  return {
    places: kept,
    index: kept.length === 0 ? -1 : Math.max(0, before - 1),
  };
};
