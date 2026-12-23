/**
 * Where a few lines read earlier are now. `at` is the 1-based line they
 * started on; the place nearest to it wins. Without all of them together the
 * first one that says something is looked for, and else `at` stays. A line
 * that ends in "…" may have been cut there.
 */
export const findMovedLines = (now: string[], lines: string[], at: number) => {
  const matches = (index: number, line: string) =>
    now[index] === line ||
    (line.endsWith("…") &&
      (now[index]?.startsWith(line.slice(0, -1)) ?? false));
  const nearest = (wanted: string[], start: number) => {
    let best: number | null = null;
    for (let index = 0; index <= now.length - wanted.length; index++) {
      if (best !== null && Math.abs(index - start) >= Math.abs(best - start)) {
        continue;
      }
      if (wanted.every((line, offset) => matches(index + offset, line))) {
        best = index;
      }
    }
    return best;
  };

  const all = lines.length > 0 ? nearest(lines, at - 1) : null;
  if (all !== null) return all + 1;
  const first = lines.findIndex((line) => /\w/.test(line));
  if (first === -1) return at;
  const found = nearest([lines[first]], at - 1 + first);
  return found === null ? at : Math.max(1, found - first + 1);
};
