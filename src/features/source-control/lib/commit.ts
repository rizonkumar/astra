/** A past commit as the app shows it, made from GitHub's answer. */

export type CommitFileStatus = "added" | "modified" | "deleted" | "renamed";

/** Why a file has no diff here. */
export type MissingPatch = "too-large" | "no-text";

export interface CommitFile {
  path: string;
  /** For a rename: where it was. */
  previousPath?: string;
  status: CommitFileStatus;
  additions: number;
  deletions: number;
  patch?: string;
  missing?: MissingPatch;
}

export interface CommitDetail {
  sha: string;
  message: string;
  author: string;
  date: string | null;
  url: string;
  /** 0 for the first commit, 2 or more for a merge. */
  parents: number;
  additions: number;
  deletions: number;
  files: CommitFile[];
  /** More files can be asked for with the next page number. */
  nextPage: number | null;
}

/** Longest diff of one file sent to the page. */
export const MAX_PATCH_CHARS = 200_000;

export interface GithubCommitFile {
  filename: string;
  previous_filename?: string;
  status: string;
  additions: number;
  deletions: number;
  changes: number;
  patch?: string;
}

const STATUS: Record<string, CommitFileStatus> = {
  added: "added",
  copied: "added",
  removed: "deleted",
  renamed: "renamed",
};

export const toCommitFile = (file: GithubCommitFile): CommitFile => {
  const fits = file.patch !== undefined && file.patch.length <= MAX_PATCH_CHARS;
  const missing: MissingPatch | undefined = fits
    ? undefined
    : // GitHub leaves the patch out of binary files (no lines counted) and of
      // diffs too big to send (lines counted).
      file.patch !== undefined || file.changes > 0
      ? "too-large"
      : "no-text";
  return {
    path: file.filename,
    previousPath: file.previous_filename,
    status: STATUS[file.status] ?? "modified",
    additions: file.additions,
    deletions: file.deletions,
    patch: fits ? file.patch : undefined,
    missing,
  };
};
