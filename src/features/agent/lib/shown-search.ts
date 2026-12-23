/**
 * The results to show: the newest, or the last ones while the next load. A
 * box that holds nothing to search for keeps neither, so an earlier query's
 * results never turn up under a new one.
 */
export const shownSearch = <T>(
  wanted: boolean,
  found: T | undefined,
  last: T | undefined,
) => (wanted ? (found ?? last) : undefined);
