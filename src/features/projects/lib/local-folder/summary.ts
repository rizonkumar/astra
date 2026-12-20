import type { SkipCounts } from "./scan";

const count = new Intl.NumberFormat("en-US");

/** "Imported 214 files · skipped 1,203 (node_modules, .git, large files)". */
export const describeImport = (imported: number, skipped: SkipCounts) => {
  const head = `Imported ${count.format(imported)} ${imported === 1 ? "file" : "files"}`;
  const total = skipped.ignored + skipped.tooLarge + skipped.overLimit;
  if (total === 0) return head;
  const reasons = [
    ...skipped.ignoredNames.slice(0, 3),
    skipped.ignored > 0 && skipped.ignoredNames.length === 0
      ? ".gitignore"
      : null,
    skipped.tooLarge > 0 ? "large files" : null,
    skipped.overLimit > 0 ? "over the limit" : null,
  ].filter(Boolean);
  return `${head} · skipped ${count.format(total)} (${reasons.join(", ")})`;
};

/**
 * The "Partial import" note kept on the project: only for files dropped by
 * size or count, not the dependencies and build output nobody wants.
 */
export const describeDropped = (skipped: SkipCounts) => {
  const parts = [
    skipped.tooLarge > 0
      ? `${count.format(skipped.tooLarge)} too large to import`
      : null,
    skipped.overLimit > 0
      ? `${count.format(skipped.overLimit)} past the import limit`
      : null,
  ].filter(Boolean);
  return parts.length ? `Skipped files: ${parts.join(", ")}.` : undefined;
};
