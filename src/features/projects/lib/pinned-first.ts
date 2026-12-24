/** `items` sorted by `compare`, with the pinned ones before the others. */
export const pinnedFirst = <Id extends string, T extends { _id: Id }>(
  items: readonly T[],
  pins: ReadonlySet<Id>,
  compare: (a: T, b: T) => number = () => 0,
) =>
  items.toSorted(
    (a, b) =>
      Number(pins.has(b._id)) - Number(pins.has(a._id)) || compare(a, b),
  );
