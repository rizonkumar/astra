/** Rules of the message queue (see `convex/queue.ts`). */

/** Messages one person can have waiting in a thread. */
export const MAX_QUEUED_MESSAGES = 10;
/** A message being edited waits this long at most, should the tab close. */
export const QUEUE_HOLD_MS = 5 * 60 * 1000;

/**
 * The oldest message that can go. One that failed or is being edited holds
 * back its sender's later ones, so theirs keep their order; others' go on.
 */
export const nextInQueue = <
  T extends { userId: string; failed: boolean; heldUntil?: number },
>(
  items: readonly T[],
  now: number,
): T | null => {
  const blocked = new Set<string>();
  for (const item of items) {
    if (blocked.has(item.userId)) continue;
    if (!item.failed && (item.heldUntil ?? 0) <= now) return item;
    blocked.add(item.userId);
  }
  return null;
};
