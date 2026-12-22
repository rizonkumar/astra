/** Works out who last changed each line of a file from its saved versions. */
import { diffLines, splitLines, toHunks } from "../../src/lib/diff";
import type { VersionSource } from "./versions";

export interface BlameStep {
  content: string;
  source: VersionSource;
  userId: string | null;
  createdAt: number;
}

/** Lines in a row that came from the same change. */
export interface BlameRun {
  lines: number;
  /** "early": from before the oldest version that is kept. */
  source: "user" | "agent" | "other" | "early";
  userId: string | null;
  createdAt: number;
}

type Entry = Omit<BlameRun, "lines">;

const entryOf = ({ source, userId, createdAt }: BlameStep): Entry => ({
  // A "restore" version keeps text that no other version had recorded.
  source: source === "restore" ? "other" : source,
  userId,
  createdAt,
});

/**
 * `steps` are the file's texts, oldest first, the last one its current text.
 * A step that brings back an earlier text (an undo, a restore) brings back
 * who wrote it too.
 */
export const blameOf = (steps: BlameStep[], complete: boolean): BlameRun[] => {
  const [first, ...rest] = steps;
  if (!first) return [];

  const origin: Entry = complete
    ? entryOf(first)
    : { source: "early", userId: null, createdAt: first.createdAt };
  let lines = splitLines(first.content);
  let entries: Entry[] = lines.map(() => origin);
  const known = new Map([[first.content, entries]]);

  for (const step of rest) {
    const next = splitLines(step.content);
    const before = known.get(step.content);
    if (before) entries = before;
    else {
      const entry = entryOf(step);
      const changed: Entry[] = [];
      let at = 0;
      for (const hunk of toHunks(diffLines(lines, next))) {
        for (; at < hunk.oldStart; at++) changed.push(entries[at]);
        for (let i = 0; i < hunk.newLines.length; i++) changed.push(entry);
        at += hunk.oldLines.length;
      }
      for (; at < entries.length; at++) changed.push(entries[at]);
      entries = changed;
      known.set(step.content, entries);
    }
    lines = next;
  }

  const runs: BlameRun[] = [];
  let previous: Entry | null = null;
  for (const entry of entries) {
    if (entry === previous) runs[runs.length - 1].lines++;
    else runs.push({ ...entry, lines: 1 });
    previous = entry;
  }
  return runs;
};
