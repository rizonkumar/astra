export interface GithubRepoRef {
  owner: string;
  repo: string;
  branch?: string;
}

const GITHUB_URL =
  /^(?:https?:\/\/)?(?:www\.)?github\.com\/([\w.-]+)\/([\w.-]+?)(?:\.git)?(?:\/tree\/([^?#]+))?\/?(?:[?#].*)?$/i;

const isDotName = (name: string) => name === "." || name === "..";

/** A branch name git would accept and that is safe to pass on. */
const isSafeBranch = (branch: string) =>
  branch.length > 0 &&
  !branch.startsWith("-") &&
  !branch.split("/").some((part) => part === "" || isDotName(part)) &&
  !/[\u0000-\u001f\u007f]/.test(branch);

/**
 * Parses `github.com/owner/repo[.git][/tree/branch]`, or returns null for
 * anything that isn't a plain repository URL (including `.`/`..` names and
 * malformed or unsafe branch names).
 */
export const parseGithubUrl = (url: string): GithubRepoRef | null => {
  const match = GITHUB_URL.exec(url.trim());
  if (!match) return null;
  const [, owner, repo, rawBranch] = match;
  if (isDotName(owner) || isDotName(repo)) return null;
  if (rawBranch === undefined) return { owner, repo };
  let branch: string;
  try {
    branch = decodeURIComponent(rawBranch);
  } catch {
    return null;
  }
  if (!isSafeBranch(branch)) return null;
  return { owner, repo, branch };
};
