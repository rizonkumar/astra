import type { MeaningResult } from "./client";

/** So few are read at a glance; there is nothing to fold away. */
const ALWAYS_SHOWN = 3;
/** Where the line is between the weakest result (0) and the best one (1). */
const CUT = 0.5;
/** Scores this close together, as a part of the best one, say nothing. */
const FLAT = 0.05;

/**
 * Splits results, closest first, into close and weak ones. A fixed score can't
 * tell them apart: one model gives unrelated code 0.1 and a good match 0.4,
 * another 0.7 and 0.85. So a result is weak when it is nearer to the weakest
 * one of the search than to the best, which comes out the same however a
 * model spreads its scores. The best one is always close.
 */
export const splitByCloseness = <Result extends Pick<MeaningResult, "score">>(
  results: Result[],
) => {
  const best = results[0]?.score ?? 0;
  const range = best - (results.at(-1)?.score ?? 0);
  if (results.length <= ALWAYS_SHOWN || range <= Math.abs(best) * FLAT) {
    return { close: results, weak: [] };
  }
  const isClose = ({ score }: Result) => best - score <= range * (1 - CUT);
  return {
    close: results.filter(isClose),
    weak: results.filter((result) => !isClose(result)),
  };
};

/** Results by file; files and what is in them stay in the order they came. */
export const groupByFile = <
  Result extends Pick<MeaningResult, "fileId" | "path">,
>(
  results: Result[],
) => {
  const files = new Map<
    Result["fileId"],
    { fileId: Result["fileId"]; path: string; results: Result[] }
  >();
  for (const result of results) {
    const { fileId, path } = result;
    const file = files.get(fileId);
    if (file) file.results.push(result);
    else files.set(fileId, { fileId, path, results: [result] });
  }
  return [...files.values()];
};
