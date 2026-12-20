export interface GithubRepoRef {
  owner: string;
  repo: string;
  branch?: string;
}

const GITHUB_URL =
  /^(?:https?:\/\/)?(?:www\.)?github\.com\/([\w.-]+)\/([\w.-]+?)(?:\.git)?(?:\/tree\/([^?#]+))?\/?(?:[?#].*)?$/i;

/** Parses `github.com/owner/repo[.git][/tree/branch]`, or returns null. */
export const parseGithubUrl = (url: string): GithubRepoRef | null => {
  const match = GITHUB_URL.exec(url.trim());
  if (!match) return null;
  const [, owner, repo, branch] = match;
  return {
    owner,
    repo,
    branch: branch ? decodeURIComponent(branch) : undefined,
  };
};
