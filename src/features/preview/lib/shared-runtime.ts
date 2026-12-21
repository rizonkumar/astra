import { PreviewRuntime } from "./preview-runtime";

/**
 * One WebContainer per page, so the Preview pane and the background command
 * runner share one runtime per project. It is torn down once nothing holds it.
 */
const runtimes = new Map<
  string,
  { runtime: PreviewRuntime; holders: number }
>();

/** The project's shared runtime; safe to call during render. */
export const getSharedRuntime = (projectId: string) => {
  let entry = runtimes.get(projectId);
  if (!entry) {
    entry = { runtime: new PreviewRuntime(), holders: 0 };
    runtimes.set(projectId, entry);
  }
  return entry.runtime;
};

/**
 * Drops runtimes of other projects that nothing holds and that never started
 * (or were reset), so the map doesn't grow with every project opened. The
 * project being retained is left alone: components may already hold it.
 */
const pruneIdleRuntimes = (keep: string) => {
  for (const [id, entry] of runtimes) {
    if (
      id !== keep &&
      entry.holders === 0 &&
      entry.runtime.getSnapshot().status === "idle"
    ) {
      runtimes.delete(id);
    }
  }
};

/** Keeps the project's runtime alive until the returned release is called. */
export const retainSharedRuntime = (projectId: string) => {
  pruneIdleRuntimes(projectId);
  getSharedRuntime(projectId);
  const entry = runtimes.get(projectId)!;
  entry.holders++;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    entry.holders--;
    if (entry.holders === 0) entry.runtime.reset();
  };
};
