/**
 * The composer's context meter: how full the thread's context window was at
 * its last reply, against the chosen model's window.
 */

/** At or above this share the meter turns to the warning tone. */
export const CONTEXT_HIGH = 80;
/** At or above this share the tooltip offers a new thread. */
export const CONTEXT_FULL = 95;

/** Whole percent used, 0–100; under 1% of a non-empty window reads 1. */
export const contextPercent = (used: number, limit: number) => {
  if (!(limit > 0) || !(used > 0)) return 0;
  const share = (used / limit) * 100;
  return Math.min(100, Math.max(1, Math.round(share)));
};

export const contextLevel = (percent: number) =>
  percent >= CONTEXT_FULL ? "full" : percent >= CONTEXT_HIGH ? "high" : "ok";

/** "950", "12.4k", "32k", "128k", "1M", "1.05M". */
export const formatTokens = (tokens: number) => {
  const trim = (value: number, digits: number) =>
    Number(value.toFixed(digits)).toString();
  if (tokens < 1000) return String(Math.round(tokens));
  if (tokens < 1_000_000)
    return `${trim(tokens / 1000, tokens < 100_000 ? 1 : 0)}k`;
  return `${trim(tokens / 1_000_000, 2)}M`;
};

export interface ThreadContextUsage {
  used: number;
  limit: number;
  /** The model the last reply ran on. */
  modelId: string | null;
}

/**
 * The meter's numbers for the model about to be used. Switching to a model
 * with a known, different window measures against that window; an unknown
 * window (a local model) keeps the thread's, unless the thread ran on a
 * local model too. `switched` says the limit is the new model's.
 */
export const meterFor = (
  usage: ThreadContextUsage,
  modelRef: string,
  windowOf: (modelRef: string) => number | undefined,
) => {
  if (!usage.modelId || usage.modelId === modelRef) {
    return { used: usage.used, limit: usage.limit, switched: false };
  }
  const limit = windowOf(modelRef);
  if (!limit || limit === usage.limit) {
    return { used: usage.used, limit: usage.limit, switched: false };
  }
  return { used: usage.used, limit, switched: true };
};
