/** Shown under "Recently used" before anything is typed. */
const MAX_SHOWN = 4;

/**
 * The commands used last, newest first, and the others as they were. Ones
 * that aren't in `items`, because they can't be run now, are left out.
 */
export const splitRecent = <T extends object>(
  items: readonly T[],
  idOf: (item: T) => string,
  recent: readonly string[],
) => {
  const byId = new Map(items.map((item) => [idOf(item), item]));
  const used = recent.flatMap((id) => byId.get(id) ?? []).slice(0, MAX_SHOWN);
  const shown = new Set(used);
  return { used, others: items.filter((item) => !shown.has(item)) };
};

/**
 * What matches, best first. One whose name is exactly what was typed leads.
 * Among equally good ones the most recently used comes first, and after those
 * the order stays as it was.
 */
export const rankCommands = <T>(
  items: readonly T[],
  scoreOf: (item: T) => number,
  idOf: (item: T) => string,
  recent: readonly string[],
  isExact: (item: T) => boolean = () => false,
) => {
  const placeOf = (item: T) => {
    const at = recent.indexOf(idOf(item));
    return at === -1 ? recent.length : at;
  };
  return items
    .map((item) => ({
      item,
      score: scoreOf(item),
      exact: Number(isExact(item)),
      place: placeOf(item),
    }))
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.exact - a.exact || b.score - a.score || a.place - b.place)
    .map(({ item }) => item);
};
