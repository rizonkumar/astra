import type { TestFile } from "./report";

/**
 * Apart from `report.ts`, whose parser needs zod: the activity bar's badge
 * and the command list only count, and they load on every page.
 */
export const countTests = (files: TestFile[]) => {
  const counts = { passed: 0, failed: 0, skipped: 0 };
  for (const file of files) {
    for (const test of file.tests) counts[test.status]++;
    if (file.message) counts.failed++;
  }
  return counts;
};
