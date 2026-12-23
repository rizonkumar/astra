import { compareValues, type Value } from "convex/values";

/**
 * Convex sends a page of messages again, all as new objects, each time one of
 * them changes, e.g. as a running reply calls a tool. This keeps the previous object for every message
 * that reads the same, so only the turn that changed renders again. Returns
 * `previous` itself when nothing changed.
 */
export const shareMessages = <T extends { _id: string }>(
  previous: T[],
  next: T[],
): T[] => {
  if (previous === next) return previous;
  const known = new Map(previous.map((message) => [message._id, message]));
  const shared = next.map((message) => {
    const before = known.get(message._id);
    return before && compareValues(before as Value, message as Value) === 0
      ? before
      : message;
  });
  return shared.length === previous.length &&
    shared.every((message, index) => message === previous[index])
    ? previous
    : shared;
};
