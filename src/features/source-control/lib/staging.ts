/** How files staged in part sit among the changes. */
import { isSecretFile } from "@/lib/secret-paths";

import type { GitChange } from "./types";

export interface StagedPart {
  path: string;
  baseSha: string | null;
}

/** A staged part of a file that no longer differs from the last sync. */
const changeFor = ({ path, baseSha }: StagedPart): GitChange => ({
  path,
  kind: baseSha ? "modified" : "added",
  binary: false,
  conflict: false,
  baseSha: baseSha ?? undefined,
});

/**
 * The changes a commit of staged parts is about: a part that is deleted here
 * now is still a change to the file, not a deletion.
 */
export const withStagedParts = (changes: GitChange[], parts: StagedPart[]) => {
  const byPath = new Map(changes.map((change) => [change.path, change]));
  for (const part of parts) byPath.set(part.path, changeFor(part));
  return [...byPath.values()].sort((a, b) => a.path.localeCompare(b.path));
};

export interface StagedState {
  path: string;
  baseSha: string | null;
  stale: boolean;
  hasStaged: boolean;
  hasUnstaged: boolean;
}

/**
 * Whether a file with nothing staged in part goes into the next commit whole.
 * Every change does at first, except one the user left out (`held`) and a file
 * that can hold secrets, which only goes once the user stages it (`chosen`).
 */
export const isStagedWhole = (
  path: string,
  held: ReadonlySet<string>,
  chosen: ReadonlySet<string>,
) => !held.has(path) && (chosen.has(path) || !isSecretFile(path));

/**
 * The text a commit would push for a file, as the diff shows it. A staged part
 * made from another synced version no longer counts: nothing is staged then.
 */
export const stagedText = ({
  part,
  stagedWhole,
  working,
  base,
}: {
  part: { content: string; stale: boolean } | null;
  stagedWhole: boolean;
  /** The file now; null when it is gone. */
  working: string | null;
  /** The synced text; null while it loads. */
  base: string | null;
}) => {
  if (part) return part.stale ? base : part.content;
  return stagedWhole && working !== null ? working : base;
};

/**
 * The "Staged changes" and "Changes" lists. A file staged in part can be in
 * both. Other files are where `isStagedWhole` puts them.
 */
export const splitChanges = (
  changes: GitChange[],
  parts: readonly StagedState[],
  isStagedWhole: (change: GitChange) => boolean,
) => {
  const byPath = new Map(parts.map((part) => [part.path, part]));
  const listed = new Set(changes.map((change) => change.path));
  const all = [
    ...changes,
    ...parts
      .filter((part) => !listed.has(part.path) && part.hasStaged)
      .map(changeFor),
  ].sort((a, b) => a.path.localeCompare(b.path));

  const staged: GitChange[] = [];
  const pending: GitChange[] = [];
  const partial = new Set<string>();
  for (const change of all) {
    const part = byPath.get(change.path);
    if (!part) {
      (isStagedWhole(change) ? staged : pending).push(change);
    } else if (part.stale) {
      // Never committed whole behind the user's back.
      pending.push(change);
    } else {
      if (part.hasStaged) {
        // What is staged of a file deleted since is still an edit of it.
        staged.push(
          change.kind === "deleted" ? { ...change, kind: "modified" } : change,
        );
      }
      if (part.hasUnstaged) pending.push(change);
      if (part.hasStaged && part.hasUnstaged) partial.add(change.path);
    }
  }
  return { staged, pending, partial };
};
