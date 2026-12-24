/** Loads something once, however often it is asked for; a failure may be tried again. */
export const lazyModule = <T>(load: () => Promise<T>) => {
  let value: T | null = null;
  let loading: Promise<T> | null = null;
  return {
    /** What it is, once it has loaded. */
    loaded: () => value,
    load: () =>
      (loading ??= load().then(
        (found) => (value = found),
        (error: unknown) => {
          loading = null;
          throw error;
        },
      )),
  };
};
