export interface IssueSummary {
  number: number;
  title: string;
  url: string;
  labels: string[];
  updatedAt: string;
  /** Markdown, cut at `MAX_ISSUE_BODY_CHARS`. */
  body: string;
}

export const MAX_ISSUE_BODY_CHARS = 12_000;

/**
 * Search words safe to put next to `repo:` in a GitHub search: without
 * colons, quotes and brackets nothing in them can be a qualifier of its own.
 */
export const issueSearchWords = (query: string) =>
  query
    .replace(/[^\p{L}\p{N}\s_-]+/gu, " ")
    .split(/\s+/)
    .map((word) => word.replace(/^-+/, ""))
    // AND, OR and NOT combine search terms.
    .filter((word) => word && !/^(?:AND|OR|NOT)$/.test(word))
    .join(" ")
    .slice(0, 200);

/** The first message of a thread that works on an issue. */
export const issuePrompt = (issue: IssueSummary) =>
  [
    `Work on GitHub issue #${issue.number}: ${issue.title}`,
    issue.url,
    issue.body.trim() && `The issue says:\n\n${issue.body.trim()}`,
  ]
    .filter(Boolean)
    .join("\n\n");
