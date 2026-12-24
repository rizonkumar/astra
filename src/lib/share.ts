type Plain = Record<string, unknown>;

const isPlain = (value: unknown): value is Plain =>
  typeof value === "object" &&
  value !== null &&
  Object.getPrototypeOf(value) === Object.prototype;

const idOf = (value: unknown) => (isPlain(value) ? value._id : undefined);

/**
 * `next`, with every part that reads the same as in `previous` replaced by the
 * object `previous` had. Convex sends a query's whole result again as new
 * objects when any of it changes; this way only what shows the part that
 * changed renders again. Returns `previous` itself when nothing changed.
 * Rows with an `_id` are matched by it, so one added in front moves no others.
 */
export const share = <T>(previous: T, next: T): T => {
  if (Object.is(previous, next)) return previous;

  if (Array.isArray(previous) && Array.isArray(next)) {
    const known = new Map(previous.map((item) => [idOf(item), item]));
    const shared = next.map((item, index) =>
      share(
        idOf(item) === undefined ? previous[index] : known.get(idOf(item)),
        item,
      ),
    );
    return shared.length === previous.length &&
      shared.every((item, index) => Object.is(item, previous[index]))
      ? previous
      : (shared as T);
  }

  if (isPlain(previous) && isPlain(next)) {
    const keys = Object.keys(next);
    const shared: Plain = {};
    let same = keys.length === Object.keys(previous).length;
    for (const key of keys) {
      shared[key] = share(previous[key], next[key]);
      same &&= key in previous && Object.is(shared[key], previous[key]);
    }
    return same ? previous : (shared as T);
  }

  return next;
};
