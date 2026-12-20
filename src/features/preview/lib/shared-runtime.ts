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

/** Keeps the project's runtime alive until the returned release is called. */
export const retainSharedRuntime = (projectId: string) => {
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
