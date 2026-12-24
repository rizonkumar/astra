/** What is needed of the page's elements, so this can be tested without one. */
export interface PlaceNode {
  isConnected: boolean;
  parentElement: PlaceNode | null;
  children: ArrayLike<PlaceNode>;
}

/** Where an element was, from its parent up to the area it belongs to. */
export type FocusPlace<T extends PlaceNode> = { parent: T; index: number }[];

/** Notes where `element` is; empty when it isn't in an area. */
export const placeOf = <T extends PlaceNode>(
  element: T,
  isArea: (node: T) => boolean,
): FocusPlace<T> => {
  const place: FocusPlace<T> = [];
  let node = element;
  while (!isArea(node)) {
    const parent = node.parentElement as T | null;
    if (!parent) return [];
    place.push({ parent, index: Array.from(parent.children).indexOf(node) });
    node = parent;
  }
  return place;
};

/**
 * What takes the place of an element that went away: something in the row that
 * moved up into its place, else in the rows before it, else after it, else the
 * same one level further out. Null when its whole area is gone.
 */
export const successorOf = <T extends PlaceNode, S>(
  place: FocusPlace<T>,
  stopIn: (node: T) => S | null,
): S | null => {
  for (const { parent, index } of place) {
    if (!parent.isConnected) continue;
    const children = Array.from(parent.children) as T[];
    const from = Math.min(Math.max(index, 0), children.length - 1);
    const nearest = [
      ...children.slice(0, from + 1).reverse(),
      ...children.slice(from + 1),
    ];
    for (const child of nearest) {
      const stop = stopIn(child);
      if (stop) return stop;
    }
  }
  return null;
};
