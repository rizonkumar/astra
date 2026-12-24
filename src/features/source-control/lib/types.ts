export type { GitChange, GitChangeKind } from "../../../../convex/lib/git";

export interface RepoSummary {
  owner: string;
  name: string;
  private: boolean;
  defaultBranch: string;
}

export interface CommitSummary {
  sha: string;
  message: string;
  author: string;
  date: string | null;
  url: string;
}

/** The push or pull that connecting a repository started. */
export interface FirstSync {
  operation: "push" | "pull";
  owner: string;
  repo: string;
  branch: string;
}

/** The `code` of the 409 returned when connecting needs the user to choose what wins. */
export const CHOOSE_STRATEGY = "choose-strategy";

export type ConnectStrategy = "replace-local" | "push-branch";

/** Git ref names Flint accepts for new branches (a safe subset of git's rules). */
export const BRANCH_NAME =
  /^(?![/.-])(?!.*(?:\.\.|\/\/|@\{|\.lock$|[/.]$))[A-Za-z0-9._/-]{1,100}$/;

/** What was typed as a branch name: spaces become dashes. */
export const toBranchName = (typed: string) =>
  typed.trim().replace(/\s+/g, "-");

/** GitHub repository names. */
export const REPO_NAME = /^[A-Za-z0-9._-]{1,100}$/;
