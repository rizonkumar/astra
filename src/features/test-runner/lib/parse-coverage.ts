import { z } from "zod";

import type { Id } from "../../../../convex/_generated/dataModel";
import {
  withPlainBreaks,
  type FileCoverage,
  type MeasuredFile,
  type Ratio,
} from "./coverage";
import { isTestFile } from "./runners";

/** Apart from `coverage.ts`, so only a coverage run loads the validator. */

const ratio = z
  .tuple([z.number().nonnegative(), z.number().nonnegative()])
  .transform(([covered, total]): Ratio => ({ covered, total }));
const lineList = z.string().regex(/^(?:\d+(?:-\d+)?(?:,|$))*$/);

const schema = z.object({
  files: z.array(
    z.object({
      path: z.string(),
      lines: ratio,
      branches: ratio,
      functions: ratio,
      covered: lineList,
      partial: lineList,
      missed: lineList,
    }),
  ),
});

/**
 * The report's project files, or null when `text` isn't a report. Built
 * files, tests and files with nothing to run are left out. `before` and
 * `after` are the project's files at the start and the end of the run.
 */
export const parseCoverage = (
  text: string,
  before: ReadonlyMap<Id<"files">, MeasuredFile>,
  after: ReadonlyMap<Id<"files">, MeasuredFile>,
): FileCoverage[] | null => {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return null;
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) return null;
  const idByPath = new Map([...before].map(([id, { path }]) => [path, id]));
  return parsed.data.files.flatMap((file) => {
    const id = idByPath.get(file.path);
    const measured = id && before.get(id);
    if (!measured || measured.content === undefined) return [];
    const { content, updatedAt } = measured;
    if (file.lines.total === 0 || isTestFile(file.path)) return [];
    const steady = after.get(id)?.content === content;
    const text = steady ? withPlainBreaks(content) : null;
    return [{ ...file, id, text, updatedAt }];
  });
};
