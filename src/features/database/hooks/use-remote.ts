import { useCallback, useEffect, useState } from "react";

import { getApiErrorMessage } from "@/features/projects/utils/api-error";

interface State<T> {
  /** What `data` and `error` answer. */
  key: string | null;
  data: T | null;
  error: string | null;
}

/**
 * Loads something by key, and again when the key changes or on `reload`.
 * The last answer stays while the next one loads, unless `scope` changed:
 * then it is about something else.
 */
export const useRemote = <T>(
  key: string | null,
  scope: string,
  load: (signal: AbortSignal) => Promise<T>,
) => {
  const [round, setRound] = useState(0);
  const [state, setState] = useState<State<T> & { scope: string }>({
    key: null,
    scope,
    data: null,
    error: null,
  });
  const wanted = key === null ? null : `${key}:${round}`;

  useEffect(() => {
    if (wanted === null) return;
    const controller = new AbortController();
    load(controller.signal).then(
      (data) => {
        if (controller.signal.aborted) return;
        setState({ key: wanted, scope, data, error: null });
      },
      (error: unknown) => {
        if (controller.signal.aborted) return;
        setState({
          key: wanted,
          scope,
          data: null,
          error: getApiErrorMessage(
            error,
            "Couldn't load this. Check your connection and try again.",
          ),
        });
      },
    );
    return () => controller.abort();
    // `wanted` names what `load` reads.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wanted, scope]);

  const mine = state.scope === scope;
  return {
    data: mine ? state.data : null,
    error: mine && state.key === wanted ? state.error : null,
    loading: wanted !== null && (state.key !== wanted || !mine),
    reload: useCallback(() => setRound((current) => current + 1), []),
  };
};
