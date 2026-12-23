/** Waits before the second and third try of a model call, in one step. */
const WAITS_MS = [2_000, 4_000];
/** A provider that asks for a longer wait than this gets the usual one. */
const MAX_ASKED_WAIT_MS = 60_000;
/** With a backup model ready, nobody waits longer than this for the first. */
const MAX_ASKED_WAIT_WITH_BACKUP_MS = 10_000;
const MAX_FAILING_WITH_BACKUP_MS = 30_000;

/**
 * How long to wait before a failed model call is made again, or null when it
 * shouldn't be, in this step. One short hiccup always gets another try; with
 * a backup ready that is all the first model gets, so it takes over in
 * seconds. Without one, the step's own retries follow, minutes apart.
 */
export const retryWait = ({
  failures,
  failingForMs,
  askedMs,
  hasBackup,
}: {
  /** Calls that failed so far, at least 1. */
  failures: number;
  /** Time since the first of them. */
  failingForMs: number;
  /** What the provider asked for (`retry-after`). */
  askedMs?: number;
  hasBackup: boolean;
}): number | null => {
  const usual = WAITS_MS[failures - 1];
  if (usual === undefined) return null;
  if (
    hasBackup &&
    (failingForMs > MAX_FAILING_WITH_BACKUP_MS ||
      (askedMs ?? 0) > MAX_ASKED_WAIT_WITH_BACKUP_MS)
  ) {
    return null;
  }
  return askedMs !== undefined && askedMs < MAX_ASKED_WAIT_MS ? askedMs : usual;
};
