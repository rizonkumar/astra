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
 * The meter's numbers for the model about to be used. `basis` says which
 * window the share is of: the thread's ("thread", same model), the newly
 * chosen model's ("current"), or, when the chosen model's
 * window is unknown, the last reply's model ("lastReply"), so the number is
 * never presented as the new model's.
 */
export const meterFor = (
  usage: ThreadContextUsage,
  modelRef: string,
  windowOf: (modelRef: string) => number | undefined,
) => {
  const thread = { used: usage.used, limit: usage.limit };
  if (!usage.modelId || usage.modelId === modelRef) {
    return { ...thread, basis: "thread" as const };
  }
  const limit = windowOf(modelRef);
  if (!limit) return { ...thread, basis: "lastReply" as const };
  return { used: usage.used, limit, basis: "current" as const };
};
